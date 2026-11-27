#!/usr/bin/env python3
"""Round 6b: the server's trace of every review (GET /crew/reviews, asked at /v2/data/crew/reviews), and the office's
journey date (one setting, off). evidence/round6b-check/ORDER.md items 1 and 2; docs/v2/plan/round6b-office-reviews-*.md.

    /usr/bin/python3 test_crew_perf.py

What is held, each in the style of test_office.py / test_thief.py:
  A. For each of the eight roles, over HTTP: what the GET gives and what it refuses. A crew member cannot read anybody's
     reviews through it (their only way to their own is /my/reviews, test_crew_reviews.py).
  B. The figures, by the one written rule: 90 days; a review counts against a driver (conductor) unless Claude's reading
     puts the fault elsewhere; at least 10 that count before a score; a talk below 60; a disagreement names nobody.
  C. The same figures for the office and the owner; the office's rows carry no date, the owner's carry the day.
  D. Nothing that is stripped for anybody today: no PNR, ticket, seat, fare, amount, boarding time or date of journey
     anywhere in any login's answer; a long number in the words is masked.
  E. The setting on: the office's rows and pulled reviews carry the day of the journey, never the time.
  F. The digest of what the office may read moves with the setting, and nobody else's does.
Then each rule broken once, in memory, to see its check go red.
No PIN is printed: the logins get random PINs in this process only, on a throw-away database.
"""
import inspect
import json
import os
import re
import sys
import tempfile
import threading
import urllib.error
import urllib.request

os.environ["DB_PATH"] = tempfile.mktemp(suffix=".db")
os.environ["ENABLE_DEMO_SEED"] = "1"
os.environ.pop("OFFICE_JOURNEY_DATE", None)
for _k in ("DATABASE_URL", "TURSO_URL", "TURSO_DATABASE_URL"):
    os.environ.pop(_k, None)
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import crew_trace as CT  # noqa: E402
import sync_server as S  # noqa: E402
import v2_perms  # noqa: E402

fails = []
ROLES = ("owner", "supervisor", "crewmanager", "office", "store", "mechanic", "driver", "conductor")
PERF = {"owner", "supervisor", "crewmanager", "office"}
DAY = 86400000
H = 3600000


def check(name, cond):
    print(("  ok  " if cond else " FAIL ") + name)
    if not cond:
        fails.append(name)


def put(store, data):
    c = S.db()
    rev = c.execute("SELECT COALESCE(MAX(rev),0) FROM records").fetchone()[0]
    S._upsert_record(c, store, data["id"], data, S.now_ms(), rev)
    c.commit()
    c.close()


# ---- the records ------------------------------------------------------------------------------------------------
S.db().close()
S.bootstrap()
now = S.now_ms()
ist = lambda ts: CT._ist(ts).strftime("%Y-%m-%d %H:%M:%S")


def dep_at(days_ago, hh):
    d = CT._ist(now - days_ago * DAY)
    return CT.parse_local("%04d-%02d-%02d %02d:00:00" % (d.year, d.month, d.day, hh))


put("buses", {"id": "bus-1", "regNo": "XX00ZZ0001"})
put("buses", {"id": "bus-2", "regNo": "XX00ZZ0002"})
put("drivers", {"id": "d-a", "name": "Test A", "busId": "bus-1", "crewRole": "driver", "userId": "u-da"})
put("drivers", {"id": "c-a", "name": "Test C", "busId": "bus-1", "crewRole": "conductor"})
put("drivers", {"id": "d-b", "name": "Test B", "busId": "bus-2", "crewRole": "driver"})
for cid, role, bus in (("d-a", "driver", "bus-1"), ("c-a", "conductor", "bus-1"), ("d-b", "driver", "bus-2")):
    put("dutylog", {"id": "dl-" + cid, "at": now - 120 * DAY, "crewId": cid, "role": role, "busId": bus})
put("rbservices", {"id": "s1", "routeIds": ["r1"], "startTime": "21:00"})
put("rbservices", {"id": "s2", "routeIds": ["r2"], "startTime": "21:00"})
# d-a and c-a: twelve trips on s1, each gate-checked with d-a. One review Claude puts on the bus (counts for nobody),
# one it puts on the driver alone (not the conductor).
A_STARS = [1, 2, 1, 3, 2, 1, 4, 2, 1, 2, 3, 1]
A_DAYS = [2, 5, 9, 12, 16, 20, 25, 33, 40, 48, 60, 75]      # no night within a day of the 7-, 30- or 90-day edge
for i, st in enumerate(A_STARS):
    dep = dep_at(A_DAYS[i], 21)
    put("gatechecks", {"id": "gc-a-%d" % i, "serviceId": "s1", "startedAt": dep - H, "busId": "bus-1",
                       "regNo": "XX00ZZ0001", "driverId": "d-a"})
    put("rbreviews", {"id": "rv-a-%d" % i, "pnr": "5550%03d" % i, "routeId": "r1", "boardAt": ist(dep + 2 * H),
                      "doj": ist(dep + 2 * H)[:10], "stars": st, "seats": ["L4"], "fare": "900", "tin": "T-%d" % i,
                      "amount": "900", "comment": "Test review %d, call 9829012345" % i, "tags": ["Driving"],
                      "source": "Test A", "dest": "Test B"})
put("rbreviewai", {"id": "ai-rv-a-2", "faults": ["bus"], "topics": ["ac"]})
put("rbreviewai", {"id": "ai-rv-a-4", "faults": ["driver"], "topics": ["driving"]})
# d-b: nine one-star trips on s2: fewer than ten that count, so no score and no talk, however bad.
for i in range(9):
    dep = dep_at(3 + i * 5, 21)
    put("gatechecks", {"id": "gc-b-%d" % i, "serviceId": "s2", "startedAt": dep - H, "busId": "bus-2",
                       "regNo": "XX00ZZ0002", "driverId": "d-b"})
    put("rbreviews", {"id": "rv-b-%d" % i, "pnr": "5551%03d" % i, "routeId": "r2", "boardAt": ist(dep + 2 * H),
                      "stars": 1, "comment": "Test bad %d" % i, "source": "Test A", "dest": "Test C"})
# A disagreement: the gate check says bus 1, redBus's assignment says bus 2. Not yet known to be anyone's. A night of
# its own, so it disputes no other trip.
dep = dep_at(4, 21)
put("gatechecks", {"id": "gc-x", "serviceId": "s1", "startedAt": dep - H, "busId": "bus-1", "regNo": "XX00ZZ0001",
                   "driverId": "d-a"})
put("rbassign", {"id": "as-s1-x", "serviceId": "s1", "date": CT.day_key(dep),
                 "obs": [{"at": dep - 1800000, "vehicleNo": "XX00ZZ0002", "driver1": "", "driver2": "", "cro": ""}]})
put("rbreviews", {"id": "rv-x", "pnr": "5552001", "routeId": "r1", "boardAt": ist(dep + 2 * H), "stars": 1,
                  "comment": "Test disputed"})
# Traced, but older than ninety days: in the list, in nobody's figures.
dep = dep_at(130, 21)
put("gatechecks", {"id": "gc-old", "serviceId": "s1", "startedAt": dep - H, "busId": "bus-1", "regNo": "XX00ZZ0001",
                   "driverId": "d-a"})
put("rbreviews", {"id": "rv-old", "pnr": "5553001", "routeId": "r1", "boardAt": ist(dep + 2 * H), "stars": 1})
# Traced to nobody.
put("rbreviews", {"id": "rv-none", "pnr": "5554001", "routeId": "nope", "boardAt": ist(now - DAY), "stars": 5,
                  "comment": "Test fine"})
put("rbcomplaints", {"id": "cs-1", "pnr": "5554001", "doj": ist(now - DAY)[:10], "text": "Test complaint"})

# ---- the server, and a login per role (random PINs in this process only) -----------------------------------------
from http.server import ThreadingHTTPServer  # noqa: E402


class _H(S.Handler):
    def log_message(self, *a):
        pass


srv = ThreadingHTTPServer(("127.0.0.1", 0), _H)
threading.Thread(target=srv.serve_forever, daemon=True).start()
BASE = "http://127.0.0.1:%d" % srv.server_address[1]


def call(path, payload=None, token=None, method="GET"):
    req = urllib.request.Request(BASE + path, data=None if payload is None else json.dumps(payload).encode(), method=method)
    req.add_header("Content-Type", "application/json")
    if token:
        req.add_header("Authorization", "Bearer " + token)
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            return r.status, json.loads(r.read() or b"{}"), dict(r.headers)
    except urllib.error.HTTPError as e:
        try:
            return e.code, json.loads(e.read() or b"{}"), dict(e.headers)
        except Exception:
            return e.code, {}, {}


TOKENS = {}
for role in ROLES:
    pin = S.CREW_DEFAULT_PIN
    while pin == S.CREW_DEFAULT_PIN or len(set(pin)) < 2 or S.pin_refusal("u-new", role, pin):
        pin = "%04d" % (int.from_bytes(os.urandom(2), "big") % 9000 + 1000)
    u = S.create_user("Test " + role, role, pin)
    st, res, _h = call("/auth/login", {"userId": u["id"], "pin": pin}, method="POST")
    TOKENS[role] = res.get("token") if st == 200 else None
    del pin
    check("a test login for %s signs in" % role, bool(TOKENS[role]))

FORBIDDEN_KEYS = ("pnr", "tin", "seats", "fare", "amount", "boardAt", "doj")


def keys_in(x):
    out = set()
    if isinstance(x, dict):
        for k, v in x.items():
            out.add(k)
            out |= keys_in(v)
    elif isinstance(x, list):
        for v in x:
            out |= keys_in(v)
    return out


def answer(role):
    return S.crew_perf_answer({"id": "u-" + role, "role": role})


# ---- the battery: every rule, as a list of failures (so each break can be seen to turn it red) --------------------
def battery(say=True):
    out = []

    def ck(name, cond):
        if say:
            check(name, cond)
        if not cond:
            out.append(name)

    os.environ.pop("OFFICE_JOURNEY_DATE", None)
    # A. roles, over HTTP, at the path the new app asks
    for role in ROLES:
        st, body, hdr = call("/v2/data/crew/reviews", token=TOKENS[role])
        if role in PERF:
            ck("A %s is answered (200)" % role, st == 200 and isinstance(body.get("reviews"), list))
            ck("A …and no cache may keep it", "no-store" in str(hdr.get("Cache-Control", "")))
        else:
            ck("A %s is refused (403), so a crew member cannot read anybody's reviews through it" % role,
               st == 403 and "reviews" not in body)
    st, _b, _h = call("/v2/data/crew/reviews")
    ck("A no session is refused (401)", st == 401)
    # B. the figures, by the written rule
    st, own = answer("owner")
    e = own.get("crew", {}).get("d-a") or {}
    ck("B the driver's twelve reviews of 90 days are theirs, newest first",
       e.get("n90") == 12 and e.get("ids") == ["rv-a-%d" % i for i in range(12)])
    ck("B …eleven count against the driver (the one Claude put on the bus does not)", e.get("counted") == 11)
    avg_d = sum(s for i, s in enumerate(A_STARS) if i != 2) / 11.0
    ck("B …the average and the passenger score are the old app's: (average - 1) / 4 x 100, rounded half up",
       e.get("avg") == round(avg_d, 2) and e.get("score") == int((avg_d - 1) / 4 * 100 + 0.5))
    ck("B …below 60 with at least ten that count: needs a talk", e.get("needsTalk") is True)
    ck("B …7 and 30 days and the one- and two-star count", e.get("n7") == 2 and e.get("n30") == 7 and e.get("low30") == 5)
    c = own.get("crew", {}).get("c-a") or {}
    ck("B the conductor on the duty log: the same trips, ten count (the driver's fault is not the conductor's)",
       c.get("n90") == 12 and c.get("counted") == 10)
    b = own.get("crew", {}).get("d-b") or {}
    ck("B nine that count, all one star: no score and no talk, the old app's minimum of ten",
       b.get("n90") == 9 and b.get("score") is None and b.get("needsTalk") is False)
    rows = {r["id"]: r for r in own.get("reviews", [])}
    ck("B every review is in the list, traced or not", len(rows) == 12 + 9 + 3)
    x = rows.get("rv-x") or {}
    ck("B a disagreement names nobody and no bus, and says so",
       x.get("confidence") == "conflict" and x.get("crew") == [] and x.get("regNo") == "")
    ck("B …and is in nobody's figures", all("rv-x" not in v.get("ids", []) for v in own.get("crew", {}).values()))
    ck("B older than 90 days: in the list, in nobody's figures",
       "rv-old" in rows and all("rv-old" not in v.get("ids", []) for v in own.get("crew", {}).values()))
    ck("B a review traced to nobody names nobody", (rows.get("rv-none") or {}).get("crew") == [])
    r0 = rows.get("rv-a-0") or {}
    ck("B a row names the bus and how its crew were found",
       r0.get("regNo") == "XX00ZZ0001" and {(z["crewId"], tuple(sorted(z["vias"]))) for z in r0.get("crew", [])}
       == {("d-a", ("duty", "gate")), ("c-a", ("duty",))})
    # C. the office and the owner
    st, off = answer("office")
    ck("C the office gets the same figures for the same people", off.get("crew") == own.get("crew"))
    ck("C …and the same fleet figures", off.get("fleet") == own.get("fleet") and (off.get("fleet") or {}).get("n30") == 15
       and (off.get("fleet") or {}).get("n7") == 5)
    ck("C the office's rows carry no date, and the answer says so", off.get("dates") is False
       and not any("date" in r for r in off.get("reviews", [])))
    ck("C the owner's carry the day of the journey", own.get("dates") is True
       and r0.get("date") == CT.day_key(CT.parse_local(ist(dep_at(2, 21) + 2 * H))))
    # D. nothing stripped for anybody
    for role in sorted(PERF):
        st, body = answer(role)
        ck("D %s's answer holds no PNR, ticket, seat, fare, amount, boarding time or date of journey" % role,
           not (keys_in(body) & set(FORBIDDEN_KEYS)))
        ck("D …and a phone number in the words is masked", not re.search(r"9829012345", json.dumps(body)))
    # E. the setting on
    os.environ["OFFICE_JOURNEY_DATE"] = "day"
    try:
        st, on = answer("office")
        ck("E the setting on: the office's rows carry the day, never the time", on.get("dates") is True and all(
            re.fullmatch(r"\d{4}-\d{2}-\d{2}", r["date"]) for r in on.get("reviews", []) if "date" in r)
           and any("date" in r for r in on.get("reviews", [])))
        ck("E …and still nothing else", not (keys_in(on) & set(FORBIDDEN_KEYS)))
        pulled = [r["data"] for r in S.pull(0, actor={"id": "u-office", "role": "office"}).get("records", [])
                  if r["store"] in ("rbreviews", "rbcomplaints")]
        ck("E the office's pulled reviews and complaints carry the day of the journey, never the time", pulled and all(
            all(re.fullmatch(r"\d{4}-\d{2}-\d{2}", str(p[f])) for f in ("boardAt", "doj") if f in p) for p in pulled)
           and any("boardAt" in p for p in pulled))
        dig_on = v2_perms.read_scope_digest("office")
    finally:
        os.environ.pop("OFFICE_JOURNEY_DATE", None)
    pulled = [r["data"] for r in S.pull(0, actor={"id": "u-office", "role": "office"}).get("records", [])
              if r["store"] in ("rbreviews", "rbcomplaints")]
    ck("E the setting off: the office's pulled reviews and complaints carry no journey date at all",
       pulled and not any(("boardAt" in p or "doj" in p) for p in pulled))
    ownp = [r["data"] for r in S.pull(0, actor={"id": "u-owner", "role": "owner"}).get("records", [])
            if r["store"] == "rbreviews" and r["id"] == "rv-a-0"]
    ck("E the owner's pulled review is whole, as before", ownp and ownp[0].get("boardAt") and ownp[0].get("pnr"))
    # F. the digest
    ck("F the office's read digest moves with the setting", v2_perms.read_scope_digest("office") != dig_on)
    os.environ["OFFICE_JOURNEY_DATE"] = "day"
    others_on = {r: v2_perms.read_scope_digest(r) for r in ROLES if r != "office"}
    os.environ.pop("OFFICE_JOURNEY_DATE", None)
    ck("F …and nobody else's", others_on == {r: v2_perms.read_scope_digest(r) for r in ROLES if r != "office"})
    return out


print("The server's trace of every review, and the office's journey date")
battery(True)


# ---- each rule broken once ----------------------------------------------------------------------------------------
def mutated(module, fn_name, old, new):
    """Replace `fn_name` in `module` with its own source with one text changed, for one run of the battery."""
    src = inspect.getsource(getattr(module, fn_name))
    if old not in src:
        return None
    ns = module.__dict__
    exec(compile(src.replace(old, new, 1), "<mutant %s>" % fn_name, "exec"), ns)
    return ns[fn_name]


BREAKS = [
    ("the role gate let a driver in", lambda: setattr(S, "CREW_PERF_ROLES", frozenset(ROLES)),
     lambda: setattr(S, "CREW_PERF_ROLES", v2_perms.REVIEWERS)),
    ("the office was sent the date with the setting off", lambda: setattr(S, "PII_ROLES", S.PII_ROLES + ("office",)),
     lambda: setattr(S, "PII_ROLES", tuple(r for r in S.PII_ROLES if r != "office"))),
    ("every review counted against everybody, Claude's reading ignored",
     lambda: setattr(S, "_rv_counts_for", lambda f, r: True), None),
    ("a score from fewer than ten reviews", lambda: setattr(S, "RV_MIN_SAMPLE", 0),
     lambda: setattr(S, "RV_MIN_SAMPLE", 10)),
    ("a disagreement given its crew", ("crew_perf_answer", 'cp["crew"] = [] if conflict else', 'cp["crew"] = [] if False else'), None),
    ("the office's pulled review kept its journey date",
     ("redact_for", "        if not day:\n            drop = drop + v2_perms.JOURNEY_DATE_FIELDS\n", ""), None),
    ("the office's digest ignored the setting",
     ("read_scope_digest", 'redact.append("journeyDate=" + ("day" if office_journey_day() else "off"))', "pass"), v2_perms),
]
for what, brk, undo in BREAKS:
    saved = {}
    if callable(brk):
        names = ("CREW_PERF_ROLES", "PII_ROLES", "_rv_counts_for", "RV_MIN_SAMPLE")
        saved = {n: getattr(S, n) for n in names}
        brk()
    else:
        mod = undo if undo is not None else S
        fn_name, old, new = brk
        saved = {"_mod": mod, "_fn": fn_name, "_orig": getattr(mod, fn_name)}
        if mutated(mod, fn_name, old, new) is None:
            check("MUTANT %s: its text is not in %s, so it proves nothing" % (what, fn_name), False)
            continue
    S._RV_ALL_MEMO.update(key=None, rows=None)
    red = battery(False)
    if "_mod" in saved:
        setattr(saved["_mod"], saved["_fn"], saved["_orig"])
    else:
        for n, v in saved.items():
            setattr(S, n, v)
    S._RV_ALL_MEMO.update(key=None, rows=None)
    check("MUTANT must fail: %s" % what, bool(red))

srv.shutdown()
print("\nRESULT: " + ("ALL PASS" if not fails else "%d FAILED -> %s" % (len(fails), fails)))
sys.exit(1 if fails else 0)
