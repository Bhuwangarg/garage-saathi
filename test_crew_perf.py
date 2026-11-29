#!/usr/bin/env python3
"""Round 6b: the server's trace of every review (GET /crew/reviews, asked at /v2/data/crew/reviews), with the day of
each review's journey for all four logins alike. evidence/round6b-check/ORDER.md item 1, ORDER-CORRECTION.md (item 2,
corrected) and RETURN-ORDER.md point 1; docs/v2/plan/round6b-office-reviews-*.md.

    /usr/bin/python3 test_crew_perf.py

What is held, each in the style of test_office.py / test_thief.py:
  A. For each of the eight roles, over HTTP: what the GET gives and what it refuses. A crew member cannot read anybody's
     reviews through it (their only way to their own is /my/reviews, test_crew_reviews.py).
  B. The figures, by the one written rule: 90 days; a review counts against a driver (conductor) unless Claude's reading
     puts the fault elsewhere; at least 10 that count before a score; a talk below 60; a disagreement names nobody.
  C. The same figures for the office and the owner, and the same day of the journey on every row: the day, never
     the time.
  D. Nothing that is stripped for anybody today: no PNR, ticket, seat, fare, amount, boarding time or date of journey
     anywhere in any login's answer; a long number in the words is masked.
  E. What the office pulls is what the live server sends it: every review and complaint the owner pulls, with the
     journey's date and time exactly as the server holds them, and still no PNR, ticket, seat, fare or amount.
CHANGED ON PURPOSE (round 6b returned, point 1; ORDER-CORRECTION.md): C held that the office's rows carry no date, and
E and F held the server's setting that sent the office the day (OFFICE_JOURNEY_DATE). The setting is gone: the office's
pulled records carry the journey's date and time as the live server sends them, which the old app's office screens
are worked out from, and the answer gives the office the day as it gives the other three.
Then each rule broken once, in memory, to see its check go red.
  F. "Needs a talk" at its edges (round 6b, the audit's list of 29 Nov, point 4): a person at 59 is marked, one at
     exactly 60 is not, and ten reviews of which nine count give no score however bad. The battery's one marked driver
     scores 25, so the line could move from 60 to 40 (the audit's break b05) with every check above still green. Three
     people of their own, added after the battery so that no figure above moves; each edge broken once.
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
    o0 = {r["id"]: r for r in off.get("reviews", [])}.get("rv-a-0") or {}
    ck("C the office's rows carry the day of the journey, the owner's day",
       o0.get("date") == r0.get("date") == CT.day_key(CT.parse_local(ist(dep_at(2, 21) + 2 * H)))
       and [(r["id"], r.get("date")) for r in off.get("reviews", [])]
       == [(r["id"], r.get("date")) for r in own.get("reviews", [])])
    ck("C …the day, never the time, on every row: every review here has a journey time the server can read",
       all(re.fullmatch(r"\d{4}-\d{2}-\d{2}", str(r.get("date"))) for r in off.get("reviews", []))
       and len(off.get("reviews", [])) == 12 + 9 + 3)
    # D. nothing stripped for anybody
    for role in sorted(PERF):
        st, body = answer(role)
        ck("D %s's answer holds no PNR, ticket, seat, fare, amount, boarding time or date of journey" % role,
           not (keys_in(body) & set(FORBIDDEN_KEYS)))
        ck("D …and a phone number in the words is masked", not re.search(r"9829012345", json.dumps(body)))
    # E. what the office pulls: what the live server sends it
    def pulled_as(role, uid):
        return {(r["store"], r["id"]): r["data"] for r in S.pull(0, actor={"id": uid, "role": role}).get("records", [])
                if r["store"] in ("rbreviews", "rbcomplaints")}
    offp, ownp = pulled_as("office", "u-office"), pulled_as("owner", "u-owner")
    ck("E the office pulls every review and complaint the owner pulls", bool(offp) and set(offp) == set(ownp))
    ck("E …with the journey's date and time exactly as the server holds them, as the live server sends them",
       all(offp[k].get(f) == ownp[k].get(f) for k in offp for f in ("boardAt", "doj"))
       and any(len(str(p.get("boardAt") or "")) > 10 for p in offp.values()))
    ck("E …and still no PNR, ticket, seat, fare or amount",
       not any(f in p for p in offp.values() for f in v2_perms.FIELD_REDACT["rbreviews"]))
    whole = ownp.get(("rbreviews", "rv-a-0")) or {}
    ck("E the owner's pulled review is whole, as before", bool(whole.get("boardAt") and whole.get("pnr")))
    return out


print("The server's trace of every review, and the day of each journey, for all four logins")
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
    ("every review counted against everybody, Claude's reading ignored",
     lambda: setattr(S, "_rv_counts_for", lambda f, r: True), None),
    ("a score from fewer than ten reviews", lambda: setattr(S, "RV_MIN_SAMPLE", 0),
     lambda: setattr(S, "RV_MIN_SAMPLE", 10)),
    ("a disagreement given its crew", ("crew_perf_answer", 'cp["crew"] = [] if conflict else', 'cp["crew"] = [] if False else'), None),
    # CHANGED ON PURPOSE (round 6b returned, point 1): the three breaks of the setting went with it; these break the day
    # the office is now sent, in the answer and in what it pulls.
    ("the office's rows lost the day of the journey",
     ("crew_perf_answer", '        if at is not None:\n            cp["date"]',
      '        if at is not None and role != "office":\n            cp["date"]'), None),
    ("a row's day sent with its time",
     ("crew_perf_answer", 'cp["date"] = crew_trace.day_key(at)', 'cp["date"] = str(rv.get("boardAt"))'), None),
    ("the office's pulled review lost its journey date",
     ("redact_for", '        drop = v2_perms.FIELD_REDACT[st]\n    elif st == "drivers"',
      '        drop = v2_perms.FIELD_REDACT[st] + ("boardAt", "doj")\n    elif st == "drivers"'), None),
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


# ---- F. "needs a talk" at its edges (round 6b, the audit's list of 29 Nov, point 4) --------------------------------
# Each person on a bus and a service of their own, every trip gate-checked with them, no night within a day of the 7-,
# 30- or 90-day edge:
#   d-59: 14 trips, five 4-star and nine 3-star: average 47/14 = 3.357, score (3.357 - 1) / 4 x 100 = 58.9, rounded 59;
#   d-60: 10 trips, four 4-star and six 3-star: average 3.4, score 60, exactly the line; and ten that count is a score;
#   d-9:  10 trips, all one star, and Claude puts one of them on the bus: nine count, so no score and no talk.
EDGE_DAYS = [3, 9, 13, 17, 22, 26, 34, 38, 42, 47, 52, 57, 63, 70]
EDGE = (("d-59", "XX00ZZ0059", [4] * 5 + [3] * 9, None),
        ("d-60", "XX00ZZ0060", [4] * 4 + [3] * 6, None),
        ("d-9", "XX00ZZ0009", [1] * 10, 3))          # the trip Claude's reading puts on the bus
for n, (cid, reg, stars, on_bus) in enumerate(EDGE):
    bus, svc, route = "bus-" + cid, "s-" + cid, "r-" + cid
    put("buses", {"id": bus, "regNo": reg})
    put("drivers", {"id": cid, "name": "Test Edge " + cid, "busId": bus, "crewRole": "driver"})
    put("dutylog", {"id": "dl-" + cid, "at": now - 120 * DAY, "crewId": cid, "role": "driver", "busId": bus})
    put("rbservices", {"id": svc, "routeIds": [route], "startTime": "21:00"})
    for i, st in enumerate(stars):
        dep = dep_at(EDGE_DAYS[i], 21)
        put("gatechecks", {"id": "gc-%s-%d" % (cid, i), "serviceId": svc, "startedAt": dep - H, "busId": bus,
                           "regNo": reg, "driverId": cid})
        rid = "rv-%s-%d" % (cid, i)
        put("rbreviews", {"id": rid, "pnr": "556%d%03d" % (n, i), "routeId": route, "boardAt": ist(dep + 2 * H),
                          "stars": st, "comment": "Test edge %s %d" % (cid, i), "source": "Test A", "dest": "Test D"})
        if i == on_bus:
            put("rbreviewai", {"id": "ai-" + rid, "faults": ["bus"], "topics": ["ac"]})


def edges(say=True):
    out = []

    def ck(name, cond):
        if say:
            check(name, cond)
        if not cond:
            out.append(name)

    S._RV_ALL_MEMO.update(key=None, rows=None)
    st, own = answer("owner")
    crew = own.get("crew", {})
    e59, e60, e9 = crew.get("d-59") or {}, crew.get("d-60") or {}, crew.get("d-9") or {}
    ck("F the answer states the rule it applies: ten that count, a talk below 60",
       own.get("rule") == {"minReviews": 10, "below": 60})
    ck("F a score of 59 (fourteen that count, average 47/14): needs a talk",
       e59.get("counted") == 14 and e59.get("score") == 59 and e59.get("needsTalk") is True)
    ck("F a score of exactly 60 (ten that count, average 3.4): no talk; and ten that count is a score",
       e60.get("counted") == 10 and e60.get("score") == 60 and e60.get("needsTalk") is False)
    ck("F ten reviews, all one star, nine that count (Claude put one on the bus): no score and no talk",
       e9.get("n90") == 10 and e9.get("counted") == 9 and e9.get("score") is None and e9.get("needsTalk") is False)
    st, off = answer("office")
    ck("F the office's answer marks the same people (its \"Needs a talk\" lists the ones marked: test_v2_today.js)",
       {k: (off.get("crew", {}).get(k) or {}).get("needsTalk") for k in ("d-59", "d-60", "d-9")}
       == {"d-59": True, "d-60": False, "d-9": False})
    return out


print("\nF. \"Needs a talk\" at its edges")
edges(True)
EDGE_BREAKS = [
    ("the line moved to 40 (the audit's b05)", "RV_TALK_BELOW", 40, None),
    ("a talk at 60 as well (<= for <)", None, None, ('e["score"] < RV_TALK_BELOW', 'e["score"] <= RV_TALK_BELOW')),
    ("a score from nine that count", "RV_MIN_SAMPLE", 9, None),
    ("the ten counted over every review, not over the ones that count",
     None, None, ('e["counted"] >= RV_MIN_SAMPLE', 'e["n90"] >= RV_MIN_SAMPLE')),
]
for what, name, value, text in EDGE_BREAKS:
    saved = {n: getattr(S, n) for n in ("RV_TALK_BELOW", "RV_MIN_SAMPLE", "crew_perf_answer")}
    if name:
        setattr(S, name, value)
    elif mutated(S, "crew_perf_answer", text[0], text[1]) is None:
        check("MUTANT %s: its text is not in crew_perf_answer, so it proves nothing" % what, False)
        continue
    red = edges(False)
    for n, v in saved.items():
        setattr(S, n, v)
    S._RV_ALL_MEMO.update(key=None, rows=None)
    check("MUTANT must fail: %s" % what, bool(red))
check("F every edge holds again after the breaks", not edges(False))

srv.shutdown()
print("\nRESULT: " + ("ALL PASS" if not fails else "%d FAILED -> %s" % (len(fails), fails)))
sys.exit(1 if fails else 0)
