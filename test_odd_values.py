#!/usr/bin/env python3
"""No record can make the server raise, whatever kind of value stands in any of its fields.

The whole-app review of 22 Dec (SRV-5): a job card whose `assignees` was not a list, or a piece whose
`history` was not one, made push() raise. The request was answered 500, which a phone takes as "try
again", so everything else that phone had to send waited behind that one card for good. Once such a
record was stored, by an old build or by hand, every later save of it raised in the same way.

This suite holds the whole class of fault, not those two fields. It takes a real record of every
store a phone may write, puts a value of the wrong kind in every place of it, one place at a time and
nested places too, and sends it in each way a record reaches the rules:

  new        nothing is stored under that id
  whole      over a good record, judged by its stamp (the old build, and every store not merged)
  change     over a good record, as a change with its base (contract 4.7: the paired stores)
  put right  the wrong value is what is STORED, and a good record is sent over it
  read       the wrong value is stored, and every role asks for it

What must hold: push() and pull() return. Refusing the record by name is an answer; raising is not.

The records of one way go up in batches, as a phone sends them, which is also what keeps this quick.
When a batch raises, its records are sent again one at a time, so that the report names the field.

    /usr/bin/python3 test_odd_values.py
"""
import contextlib
import copy
import gc
import io
import json
import os
import sqlite3
import sys
import tempfile
import time
import traceback

os.environ["DB_PATH"] = tempfile.mktemp(suffix=".db")
os.environ["UPLOADS_DIR"] = tempfile.mkdtemp(prefix="gs-odd-up-")
os.environ["RATE_LIMIT_OFF"] = "1"
os.environ.pop("ENABLE_DEMO_SEED", None)
for _k in ("DATABASE_URL", "TURSO_URL", "TURSO_DATABASE_URL"):
    os.environ.pop(_k, None)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import hazri_rules  # noqa: E402

# The hazri judges a mark by its night, so these two are counted from today: the night that is running, and the one
# before it, which has ended and whose stored night stands in the table (main).
HZ_NIGHT = hazri_rules.night_of(time.time() * 1000)
HZ_ENDED = hazri_rules.add_nights(HZ_NIGHT, -1)
os.environ["HAZRI_FIRST_NIGHT"] = HZ_ENDED

import sync_server as S  # noqa: E402

T = 1700000000000                  # any day; every stamp below is counted from it
FAILS = []


def check(label, cond, detail=""):
    print("  %s  %s" % ("ok " if cond else "FAIL", label))
    if not cond:
        if detail:
            print("        " + detail)
        FAILS.append(label)


def who(uid, role):
    return {"id": uid, "name": uid, "role": role}


OWNER, SUP = who("u-owner", "owner"), who("u-sup", "supervisor")
CREW, OFFICE = who("u-crew", "crewmanager"), who("u-office", "office")
STORE, MECH = who("u-store", "store"), who("u-mech", "mechanic")
DRIVER, COND = who("u-drv", "driver"), who("u-cond", "conductor")
EVERYBODY = (OWNER, SUP, CREW, OFFICE, STORE, MECH, DRIVER, COND)

# One real-shaped record per store, with every field some rule, merge or redaction reads.
PHOTO = "/uploads/p1.jpg"
REAL = {
    "buses": dict(regNo="RJ14AB0001", model="Volvo", odometer=120000, company="c1", engine="E1", chassis="C1",
                  serviceIntervalKm=20000, lastServiceOdo=110000, usesDef=True, photos=[PHOTO], status="active",
                  docs=[dict(type="Permit", number="P1", expiry="2027-01-01", photo=PHOTO)]),
    "drivers": dict(name="A driver", crewRole="driver", phone="0", altPhone="0", license="L1", salaryMonthly=1, busId="b1",
                    driverSlot=1, userId="u-drv", status="active", photo=PHOTO, joinedAt=T, leftAt=None, leftReason="",
                    docs=dict(licence=dict(number="L1", expiry="2027-01-01", photo=PHOTO))),
    "jobcards": dict(busId="b1", problem="brake", status="open", priority="high", reportedBy="u-sup", createdAt=T,
                     assignedTo="u-mech", assignees=[dict(userId="u-mech", task="pads")], prevAssignees=["u-m2"],
                     partsUsed=[dict(partId="p1", qty=2, reused=False)], partRequests=[dict(id="r1", partId="p1", qty=1, status="open")],
                     coreReturns=[dict(id="k1", partId="p1", photo=PHOTO)], busMoves=[dict(at=T, by="u-sup", busId="b1")],
                     beforePhotos=[PHOTO], afterPhotos=[PHOTO], billPhotos=[PHOTO], notes=[dict(id="n1", at=T, text="x", by="u-sup")],
                     outside=True, outsideCity="Agra", externalVendor="V", externalCost=10, enterAt=T, outAt=T, startedAt=T,
                     labourHours=1.5, odometer=120000, closedAt=T, closedBy="u-sup", verifiedAt=T, verifiedBy="u-sup",
                     closeNoBillReason="lost", gatePassNo="OJ-1", gatePassId="gp1"),
    "components": dict(kind="Tyre", label="Tyre 1", serial="S1", state="installed", busId="b1", position="FL", cost=100,
                       lifeKm=80000, maxRefurb=2, refurbCount=1, installedAt=T, installedOdo=100000,
                       history=[dict(id="h1", type="install", at=T, busId="b1", cost=5, passId="gp1", billPhoto=PHOTO)]),
    "gatechecks": dict(busId="b1", serviceId="s1", driverId="d1", driverName="A driver", userId="u-drv", startedAt=T, at=T,
                       status="held", photo=PHOTO, items=dict(ac=dict(ok=True, photo=PHOTO, note="n"), horn=dict(ok=False)),
                       decision=dict(verdict="hold", by="u-sup", byRole="supervisor", at=T, reason="r"),
                       pastDecisions=[dict(verdict="hold", by="u-sup", at=T)], failedBefore=["horn"]),
    "parts": dict(name="Pad", partNo="N1", category="Brakes", unit="pc", qty=5, reorderLevel=2, levelAt=T, unitCost=10, photo=PHOTO),
    "ledger": dict(partId="p1", type="out", qty=1, jobId="j1", by="u-store", at=T, reason="issue"),
    "purchases": dict(supplier="V", amount=100, at=T, billPhoto=PHOTO, items=[dict(partId="p1", qty=1, rate=10)],
                      paymentStatus="due", paidAt=T, paidBy="u-owner"),
    "vendors": dict(name="V", phone="0", email="v@example.com", gstin="G1", category="Tyres", notes="n", createdAt=T),
    "audits": dict(at=T, by="u-store", lines=[dict(partId="p1", system=5, counted=4)]),
    "fuel": dict(busId="b1", at=T, litres=100, cost=9000, odometer=120000, place="Agra", pump="P", by="u-crew"),
    "def": dict(busId="b1", at=T, litres=10, cost=500, odometer=120000, by="u-crew"),
    "attendance": dict(userId="u-drv", type="in", at=T, lat=26.9, lng=75.8, selfie=PHOTO, late=False, receivedAt=T, atUnverified=True),
    "usage": dict(userId="u-drv", day="2023-11-14", role="driver", screens=dict(home=2), acts=dict(save=1), n=3),
    "incidents": dict(busId="b1", driverId="d1", type="accident", at=T, cost=10, note="n", photo=PHOTO, photos=[PHOTO], by="u-sup"),
    "claims": dict(incidentId="i1", busId="b1", driverId="d1", accidentAt=T, place="Agra", note="n", photos=[PHOTO],
                   attach=dict(licence=True), claimNo="C1", claimNoBy="u-sup", claimNoAt=T, toldHow="phone", toldRef="R",
                   toldOtherWayAt=T, toldOtherWayBy="u-sup", survey=dict(name="S", phone="98290", date="2026-01-02", by="u-sup", at=T),
                   estimate=dict(amount=95000, date="2026-01-03", by="u-sup", at=T), approved=dict(amount=90000, date="2026-01-04", note="n"),
                   paid=dict(how="us", amount=90000, date="2026-01-05", ref="R"), closed=dict(how="settled", date="2026-01-06", by="u-sup", at=T),
                   closeLog=[dict(what="close", how="settled", date="2026-01-06", by="u-sup", at=T)], notClaimSuggest=dict(why="small", by="u-sup", at=T),
                   suggestLog=[dict(what="suggest", why="small", by="u-sup", at=T)]),
    # The insurance tracker's: a policy of a bus, the two marks a bus can have, and a follow-up on a claim. Each has the id
    # its own fields give it (named() below).
    "policies": dict(kind="policy", busId="b1", number="P 1", numberKey="P1", start="2026-01-01", expiry="2026-12-31", premium=40000, idv=900000,
                     cover="comp", pdf=["/uploads/" + "0" * 32 + ".pdf"], how="typed", renews="po-b1-2025-12-31", correctedFrom="po-b1-2026-12-30",
                     enteredBy="u-sup", enteredAt=T, changedBy="u-owner", changedAt=T),
    "policies off": dict(kind="off", busId="b1", on=True, reason="other", otherWhy="lent", by="u-owner", at=T),
    "policies hand": dict(kind="hand", busId="b1", on=True, note="with the agent", by="u-owner", at=T),
    "claimnotes": dict(claimId="cl-i1", incidentId="i1", text="surveyor called", lookAgain="2027-01-01", by="u-sup", at=T),
    "breakdowns": dict(busId="b1", at=T, place="Agra", system="Brakes", note="n", hoursOff=2, jobId="j1", by="u-sup"),
    "driverreports": dict(busId="b1", driverId="d1", category="Brakes", problem="n", at=T, status="open", jobId=None, resolvedAt=None,
                          photo=PHOTO),
    "gatepasses": dict(no="OJ-1", status="out", vendorName="V", busId="b1", jobId="j1", componentId="k1", regNo="RJ14AB0001",
                       engineNo="E1", chassisNo="C1", unitName="Starter", unitSerial="S1", remark="", issuedBy="u-store", issuedAt=T,
                       returnedAt=T, returnedBy="u-store", returnSerial="S1", serialMismatch=False, cost=5, returnRemark="", billPhoto=PHOTO),
    "routes": dict(busId="b1", name="Agra", stops=[dict(id="st1", name="A", lat=26.9, lng=75.8, radius=200, time="20:00", go="20:00")]),
    "triplog": dict(busId="b1", stopId="st1", day="2023-11-14", at=T, sched="20:00", lateMin=3),
    "trips": dict(driverId="d1", busId="b1", status="active", allowance=1000, startedAt=T, closedAt=None, closedBy=None,
                  expenses=[dict(id="e1", cat="toll", amt=50, at=T, note="n", photo=PHOTO)]),
    "dutylog": dict(at=T, by="u-sup", crewId="d1", name="A driver", role="driver", busId="b1", reg="RJ14AB0001", reason="assign"),
    "nightlist": dict(date="2023-11-14", buses=dict(b1=dict(running=True, at=T, by="u-sup"))),
    "crewnotes": dict(crewId="d1", at=T, by="u-office", text="spoke to him", kind="call"),
    "rbalias": dict(name="Raju", regNo="RJ14AB0001", role="driver", crewId="d1", status="approved", auto=False, reason="r",
                    evidence=dict(trips=3), decidedBy="u-sup", decidedAt=T, history=[dict(at=T, by="u-sup", crewId="d1", status="approved")]),
    "meta": dict(key="garage", v=dict(labourRate=100, lateAfter="09:30", lat=26.9, lng=75.8, radius=200),
                 insurers=[dict(id="in1", name="I", email="i@example.com")], policyInsurer=dict(c1="in1")),
    "users": dict(name="A login", role="driver"),
    # A mark of the crew hazri, before its night ends and, with a reason, after.
    "hazri": dict(night=HZ_NIGHT, crewId="d1", mark="leave", busId=None, seat=None, until=HZ_NIGHT, reason="r",
                  item="seated:d1", answer=0, buses=None, over=["hz-%s-aaaa" % HZ_NIGHT], via="night", madeAt=T),
    "hazri ended": dict(night=HZ_ENDED, crewId="d1", mark="duty", busId="b1", seat="d1", until=None, reason="r",
                        item="unset", answer=1, buses=["b1"], over=["hz-%s-aaaa" % HZ_ENDED], via="night", madeAt=T),
}
# Whose rules are their own in a store. The owner and the supervisor send every store.
ALSO = {
    "jobcards": (MECH, STORE), "components": (STORE, CREW), "gatechecks": (DRIVER,), "trips": (DRIVER,), "triplog": (DRIVER,),
    "drivers": (CREW,), "attendance": (DRIVER,), "usage": (DRIVER,), "driverreports": (DRIVER, MECH), "fuel": (CREW,), "def": (CREW,),
    "crewnotes": (OFFICE,), "rbalias": (CREW,), "gatepasses": (STORE,), "parts": (STORE,), "ledger": (STORE,),
    "purchases": (STORE,), "nightlist": (CREW,), "dutylog": (CREW,), "incidents": (CREW,),
    # The office writes policies whole, and of a bus and the garage's settings only the insurance part (marked so).
    "hazri": (CREW,), "hazri ended": (CREW,),
    "policies": (OFFICE,), "policies off": (OFFICE,), "policies hand": (OFFICE,), "buses": (OFFICE,), "meta": (OFFICE,),
}
ODD = [True, 7, 1.5, "x", {"a": 1}, [[1]], None]
# What stands where a list of things should: each of them has a key that cannot be looked up in a set.
ODD_LISTS = [[7], [None], [{"id": [1], "type": {"a": 1}, "at": [], "number": {}, "partId": [], "userId": {}, "crewId": []}]]


def places(value, path=()):
    """Every place in a record a value stands in: ("history",), ("history", 0), ("history", 0, "at")."""
    if path:
        yield path
    if isinstance(value, dict):
        for k in value:
            for p in places(value[k], path + (k,)):
                yield p
    elif isinstance(value, list):
        for i in range(len(value)):
            for p in places(value[i], path + (i,)):
                yield p


def put(record, path, value):
    out = copy.deepcopy(record)
    at = out
    for k in path[:-1]:
        at = at[k]
    at[path[-1]] = copy.deepcopy(value)
    return out


def at_path(record, path):
    for k in path:
        record = record[k]
    return record


_n = [0]


def named(name, data):
    """The store, the id and the record of the next case. A policy's id says what it is, its bus and its last day, a claim's
    its accident, and one whose id does not fit is turned down before any rule reads it."""
    _n[0] += 1
    store = name.split(" ")[0]
    rid = "%s-%d" % (store, _n[0])
    if store == "policies":
        rid = {"policies": "po-%s-2026-12-31", "policies off": "off-%s", "policies hand": "hand-%s"}[name] % rid
    elif store == "claims":
        rid = "cl-" + rid
    elif store == "claimnotes":
        rid = "cn-%s" % rid.replace("-", "")
    elif store == "meta":
        rid = "garage"                        # the one row of it that is shared
    elif store == "hazri":
        rid = "hz-%s-%s" % (REAL[name]["night"], rid)
    return store, rid, mine(store, rid, data)


def mine(store, rid, data):
    """`data` as the record of that id: a policy's bus and a claim's accident are the ones its id names, unless the wrong
    value stands there."""
    if store == "policies" and data.get("busId") == "b1":
        data = dict(data, busId=rid[rid.index("-") + 1:].replace("-2026-12-31", ""))
    if store == "claims" and data.get("incidentId") == "i1":
        data = dict(data, incidentId=rid[3:])
    return dict(data, id=rid)


def cases(store):
    """(what it is called, the good record, the one with a wrong value in it, the top field that holds it)."""
    good = REAL[store]
    for path in places(good):
        was = at_path(good, path)
        odd = ODD if len(path) == 1 else [7, {"a": 1}, [[1]], None]
        for v in list(odd) + (ODD_LISTS if isinstance(was, list) else []):
            if type(v) is type(was) and not isinstance(v, (list, dict)):
                continue           # not a wrong kind there
            yield "%s.%s = %s" % (store, ".".join(map(str, path)), json.dumps(v)[:40]), good, put(good, path, v), path[0]


def store_rows(rows):
    """Straight into the table, as an old build or a hand left them."""
    c = sqlite3.connect(S.DB)
    rev = c.execute("SELECT COALESCE(MAX(rev),0) FROM records").fetchone()[0]
    out = []
    for store, rid, data in rows:
        rev += 1
        out.append((store, rid, json.dumps(dict(data, updatedAt=T)), T, rev))
    c.executemany("INSERT OR REPLACE INTO records(store,id,data,updatedAt,rev) VALUES(?,?,?,?,?)", out)
    c.commit()
    c.close()
    return rev


def forget(store):
    """Every case of a store off the table; what the others hang on stays."""
    c = sqlite3.connect(S.DB)
    c.execute("DELETE FROM records WHERE store=? AND id NOT IN ('b1','d1','j1','i1','p1','cl-i1',?)",
              (store, "hn-" + HZ_ENDED))
    c.commit()
    c.close()


def raised(fn):
    """None, or where it raised. The server's own print lines are kept off this report."""
    try:
        with contextlib.redirect_stdout(io.StringIO()):
            fn()
        return None
    except Exception as e:
        here = [f for f in traceback.extract_tb(e.__traceback__) if f.filename.startswith(os.path.dirname(S.__file__))]
        said = "%s in %s, line %d" % (type(e).__name__, here[-1].name if here else "?", here[-1].lineno if here else 0)
        del e
    gc.collect()                   # the connection a raise leaves open would lock this file
    return said


calls = [0]


def send(batch, actor):
    """[(case, where it raised)] for one batch of (case, record to send)."""
    calls[0] += len(batch)
    if raised(lambda: S.push([copy.deepcopy(r) for _, r in batch], actor)) is None:
        return []
    return [(name, w) for name, w in ((name, raised(lambda: S.push([copy.deepcopy(r)], actor))) for name, r in batch) if w]


def in_batches(rows, n=150):
    return [rows[i:i + n] for i in range(0, len(rows), n)]


def tell(label, bad):
    seen = {}
    for name, w in bad:
        seen.setdefault(w, []).append(name)
    check(label, not bad, "; ".join("%s: %d, e.g. %s" % (w, len(l), l[0]) for w, l in sorted(seen.items())[:4]))


def main():
    with contextlib.redirect_stdout(io.StringIO()):
        S.db().close()
    known = set(S.WRITE_ROLES) - {s for s, roles in S.WRITE_ROLES.items() if not roles}
    check("a real record stands here for every store a phone may write", known <= {n.split(" ")[0] for n in REAL}, str(sorted(known - set(REAL))))
    store_rows([("buses", "b1", REAL["buses"]), ("drivers", "d1", REAL["drivers"]), ("jobcards", "j1", REAL["jobcards"]),
                ("incidents", "i1", REAL["incidents"]), ("parts", "p1", REAL["parts"]), ("claims", "cl-i1", REAL["claims"]),
                ("hazri", "hn-" + HZ_ENDED, {"id": "hn-" + HZ_ENDED, "night": HZ_ENDED, "list": ["b1"], "buses": {},
                                             "people": {"d1": {"mark": "off", "rests": "none"}}, "items": [],
                                             "entries": []})])

    ways = ("new", "whole", "change", "put right", "put right by a change")
    bad = {w: [] for w in ways}
    bad["read"], bad["reminders"] = [], []
    S.insurance_wa_set, S.INSURANCE_WA_TO, S.insurance_jobs.in_send_window = (lambda: True), "9829000000", (lambda now: True)
    sent = {w: 0 for w in bad}
    for kind in sorted(REAL):
        all_cases = list(cases(kind))
        for actor in (OWNER, SUP) + ALSO.get(kind, ()):
            for way in ways:
                if "change" in way and kind.split(" ")[0] not in S._PAIRED_STORES:
                    continue
                rows, up = [], []
                for name, good, odd, field in all_cases:
                    store, rid, data = named(kind, good if way.startswith("put right") else odd)
                    if way != "new":
                        rows.append((store, rid, mine(store, rid, odd if way.startswith("put right") else good)))
                    if actor is OFFICE and store in ("buses", "meta"):
                        data = dict(data, _insurancePart=True)
                    rec = dict(store=store, id=rid, updatedAt=T + 1000, data=data)
                    if "change" in way:
                        rec.update(base=T, touched=[field], sending=dict(id=["odd-%d" % _n[0]], before=[]))
                    up.append(("%s, sent by the %s" % (name, actor["role"]), rec))
                sent[way] += len(up)
                if kind == "meta":            # one row, so each case on its own over a row put back
                    for i, one in enumerate(up):
                        forget("meta")
                        store_rows(rows[i:i + 1])
                        bad[way] += send([one], actor)
                    continue
                store_rows(rows)
                for batch in in_batches(up):
                    bad[way] += send(batch, actor)
        # Read: what is stored wrong is asked for by everybody, in one page and then, if that raises, one at a time.
        rows = []
        for name, good, odd, field in all_cases:
            rows.append((name, named(kind, odd)))
        first = store_rows([r for _, r in rows]) - len(rows)
        for actor in EVERYBODY:
            sent["read"] += len(rows)
            if kind == "meta" or raised(lambda: S.pull(first, actor=actor)) is not None:
                for name, row in rows:
                    rev = store_rows([row])
                    w = raised(lambda: S.pull(rev - 1, actor=actor))
                    if w:
                        bad["read"].append(("%s, asked for by the %s" % (name, actor["role"]), w))
        # And read by the server itself: which buses run, and whose policy is running out (POST /ai/insurance).
        if kind != "meta":
            w = raised(lambda: S.insurance_tick(T, send=lambda *a, **k: None))
            if w:
                bad["reminders"].append((kind, w))
        forget(kind.split(" ")[0])

    said = {"new": "a new record", "whole": "a record sent whole over a good one", "change": "a change to a good one",
            "put right": "a good record sent over a wrong one", "put right by a change": "a change that puts a wrong one right",
            "read": "a wrong one read by every role"}
    for w in ways + ("read",):
        tell("%s: %d tried, none raises" % (said[w], sent[w]), bad[w])
    tell("the insurance reminders, over the wrong ones of every store: none raises", bad["reminders"])

    # What the phone wraps a record in is as open to a wrong value as the record is.
    good = dict(REAL["jobcards"], id="env")
    env = []
    for k in ("store", "id", "data", "updatedAt", "base", "touched", "sending"):
        for v in ODD + ODD_LISTS:
            env.append(("the wrapping's %s = %s" % (k, json.dumps(v)[:40]),
                        dict(dict(store="jobcards", id="env", updatedAt=T + 1000, data=good, base=T, touched=["problem"],
                                  sending=dict(id=["e"], before=[])), **{k: v})))
    for v in ODD + ODD_LISTS:
        env.append(("sending.id = %s" % json.dumps(v)[:40], dict(store="jobcards", id="env", updatedAt=T + 1000, data=good, base=T,
                                                                 touched=["problem"], sending=dict(id=v, before=v))))
    store_rows([("jobcards", "env", good)])
    tell("a wrong value in what the phone wraps a record in: %d tried, none raises" % len(env), send(env, SUP))

    # And the point of it all: beside one bad record, the good ones of the same sending land.
    landed = []
    for store, field, v in (("jobcards", "assignees", 7), ("jobcards", "assignees", {"a": 1}), ("components", "history", 1.5)):
        _n[0] += 1
        beside = "beside-%d" % _n[0]
        batch = [dict(store="usage", id=beside + "a", updatedAt=T, data=dict(REAL["usage"], id=beside + "a", userId="u-sup")),
                 dict(store=store, id=beside, updatedAt=T, data=dict(REAL[store], id=beside, **{field: v})),
                 dict(store="usage", id=beside + "b", updatedAt=T, data=dict(REAL["usage"], id=beside + "b", userId="u-sup"))]
        if raised(lambda: S.push(batch, SUP)) is None:
            c = sqlite3.connect(S.DB)
            landed.append({r[0] for r in c.execute("SELECT id FROM records WHERE id LIKE ?", (beside + "%",))} == {beside + "a", beside + "b"})
            c.close()
        else:
            landed.append(False)
    check("beside a card or a piece whose list is no list, the other records of that sending land and it does not", landed == [True] * 3, str(landed))


if __name__ == "__main__":
    t0 = time.time()
    try:
        main()
    finally:
        for f in (S.DB, S.DB + "-wal", S.DB + "-shm"):
            if os.path.exists(f):
                os.unlink(f)
    print("  (%.1f s, %d records sent)" % (time.time() - t0, calls[0]))
    print("ALL PASS" if not FAILS else "%d FAILED: %s" % (len(FAILS), "; ".join(FAILS)))
    sys.exit(1 if FAILS else 0)
