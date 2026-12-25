#!/usr/bin/env python3
"""The small rules of 22 Dec, as the server keeps them (docs/v2/plan/saathi-next-small-rules-ui.md).

R1   a supplier's bill is marked paid by the owner and the supervisors; the storekeeper enters it, unpaid.
R2   a person changes their own PIN with the one they use now; a wrong one counts as a wrong sign-in.
R3   a report its driver took back is answered all the same by a job card made from it on a phone that had not heard.
R4   a bus's own reading is put down by the owner alone, who says which number was wrong.
R6b  the same new supplier typed on two phones is one supplier, and its bills go with it.
     And a part deleted by hand stays deleted when a phone that has not heard of it writes it (25 Dec).

Drives push() against a throwaway SQLite file and, where a sign-in is part of it, a real server on loopback on a
port the OS picks. PINs are made up for the run and never printed.

    /usr/bin/python3 test_small_rules.py
"""
import contextlib
import io
import json
import os
import sys
import sqlite3
import tempfile
import threading
import time
import urllib.error
import urllib.request

os.environ["DB_PATH"] = tempfile.mktemp(suffix=".db")
os.environ.pop("ENABLE_DEMO_SEED", None)
for _k in ("DATABASE_URL", "TURSO_URL", "TURSO_DATABASE_URL"):
    os.environ.pop(_k, None)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import sync_server as S  # noqa: E402

FAILS = []
OWNER = {"id": "u-own", "role": "owner", "name": "Test Owner"}
SUP = {"id": "u-sup", "role": "supervisor", "name": "Test Supervisor"}
STORE = {"id": "u-st", "role": "store", "name": "Test Store"}
STORE2 = {"id": "u-st2", "role": "store", "name": "Test Store Two"}


def check(label, cond, detail=""):
    print("  %s  %s" % ("ok " if cond else "FAIL", label))
    if not cond:
        if detail != "":
            print("        %s" % (detail,))
        FAILS.append(label)


def stamp():
    """A device's clock at the moment it saves: the server's own, a little later each time."""
    time.sleep(0.003)
    return S.now_ms()


def rec(store, data, upd=None, **beside):
    return dict({"store": store, "id": data["id"], "data": json.loads(json.dumps(data)), "updatedAt": upd or stamp()},
                **json.loads(json.dumps(beside)))


def push(who, *records):
    return S.push(json.loads(json.dumps(records)), who)


def row(store, rid):
    """(data, stamp, rev) as stored, or (None, None, None)."""
    c = S.db()
    try:
        got = c.execute("SELECT data, updatedAt, rev FROM records WHERE store=? AND id=?", (store, rid)).fetchone()
    finally:
        c.close()
    return (json.loads(got[0]), got[1], got[2]) if got else (None, None, None)


def edit(who, store, rid, change, held=None, **beside):
    """`who` changes `change` on the stored copy, or on `held` (data, stamp), and their phone names what it changed."""
    copy, base = (held or row(store, rid))[:2]
    return push(who, rec(store, dict(copy, **change), base=base, touched=sorted(change), **beside))


def landed(r):
    return r["applied"] > 0 and not r["refused"]


def why(r):
    return [x["reason"] for x in r["refused"]]


S.bootstrap()

print("R1. A supplier's bill is marked paid by the owner and the supervisors only")
NOT_YOURS, ENTERED = "only the owner or a supervisor marks a bill as paid", "a bill cannot be changed after it is entered"


def bill(rid, **more):
    return dict({"id": rid, "supplier": "Test Spares", "vendorId": "v-t", "billNo": "T-1", "amount": 1000, "items": "Belt x1",
                 "lines": [], "billPhoto": "", "paymentStatus": "pending", "paidAt": None, "paidBy": None, "at": 1}, **more)


def paid(who):
    return {"paymentStatus": "paid", "paidAt": stamp(), "paidBy": who["id"]}


r = push(STORE, rec("purchases", bill("pu-1")))
check("the storekeeper enters a bill", landed(r) and row("purchases", "pu-1")[0]["paymentStatus"] == "pending", r)
was = row("purchases", "pu-1")
for how, r in (("named", edit(STORE, "purchases", "pu-1", paid(STORE))),
               ("sent whole, as an older phone does", push(STORE, rec("purchases", dict(was[0], **paid(STORE)))))):
    check("the storekeeper marks it paid, %s: refused with that sentence, and nothing moved" % how,
          why(r) == [NOT_YOURS] and row("purchases", "pu-1") == was, r)
r = edit(STORE, "purchases", "pu-1", dict(paid(STORE), amount=1))
check("paid and another amount: told that a bill is not changed", why(r) == [ENTERED] and row("purchases", "pu-1") == was, r)
r = push(STORE, rec("purchases", dict(was[0], _deleted=True)))
check("the storekeeper deletes it: refused as ever", why(r) == ["bills cannot be deleted"], r)
edit(OWNER, "purchases", "pu-1", {"amount": 1100})
r = edit(STORE, "purchases", "pu-1", {}, held=was)
check("a save of theirs that changes nothing, on a copy from before the owner put the amount right: taken, not told off",
      landed(r) and row("purchases", "pu-1")[0]["amount"] == 1100, r)
for who in (SUP, OWNER):
    rid = "pu-" + who["role"]
    push(STORE, rec("purchases", bill(rid)))
    r = edit(who, "purchases", rid, paid(who))
    got = row("purchases", rid)[0]
    check("the %s marks a bill paid: it is, with the day and the name" % who["role"],
          landed(r) and got["paymentStatus"] == "paid" and got["paidBy"] == who["id"] and got["paidAt"], [r, got])
    r = push(STORE, rec("purchases", dict(row("purchases", rid)[0], paymentStatus="pending", paidAt=None, paidBy=None)))
    check("  ...and the storekeeper cannot take that back", why(r) == [NOT_YOURS]
          and row("purchases", rid)[0]["paymentStatus"] == "paid", r)
at = stamp()
first = dict(rec("purchases", bill("pu-2", **paid(STORE)), at), base=0, touched=["paymentStatus"],
             sending={"id": ["pagea", 1], "was": {}, "back": {}, "over": []})
r = push(STORE, first)
got, now_at, _ = row("purchases", "pu-2")
check("a new bill the storekeeper sends as paid is stored, as not paid, with no day and no name",
      landed(r) and (got["paymentStatus"], got["paidAt"], got["paidBy"], got["amount"]) == ("pending", None, None, 1000), [r, got])
check("  ...above the stamp it came with, so that phone hears it", now_at > at and got["updatedAt"] == now_at, [at, now_at])
r = push(STORE, dict(first, sending={"id": ["pagea", 2], "was": {f: ["pagea", 1] for f in first["touched"]}, "back": {}, "over": []}))
check("  ...and sent again because the answer was lost it is taken, and changes nothing",
      r["applied"] == 1 and not r["refused"] and row("purchases", "pu-2")[1] == now_at, r)
r = push(SUP, rec("purchases", bill("pu-3", **paid(SUP))))
check("a new bill a supervisor sends as paid is paid", landed(r) and row("purchases", "pu-3")[0]["paymentStatus"] == "paid", r)

print("\nR4. A bus's own reading is put right by the owner")
OWNERS, MOVED = "only the owner corrects the odometer of a bus", "the reading of this bus changed after it was opened"
WRONG, SVC = 1250000, 1240000


def bus(rid, **more):
    push(OWNER, rec("buses", dict({"id": rid, "regNo": "RJ14 T 1", "company": "Test A", "odometer": WRONG, "odometerAt": 1000,
                                   "lastServiceOdo": SVC, "serviceIntervalKm": 10000}, **more)))
    return row("buses", rid)


def right(was, km, svc=None, svc_was=None):
    """What the owner's sheet writes (plan, section 4)."""
    at = stamp()
    return dict({"odometer": km, "odometerAt": at, "odoFix": {"was": was, "svcWas": svc_was, "at": at}},
                **({} if svc is None else {"lastServiceOdo": svc}))


def reads(rid):
    b = row("buses", rid)[0]
    return b["odometer"], b["lastServiceOdo"]


bus("b-1")
r = edit(OWNER, "buses", "b-1", right(WRONG, 125000, 124000, SVC))
got = row("buses", "b-1")[0]
check("the owner puts 1,250,000 down to 125,000 and the last service with it: stored, with the day and what was wrong",
      landed(r) and reads("b-1") == (125000, 124000) and got["odometerAt"] == got["odoFix"]["at"]
      and got["odoFix"]["was"] == WRONG, [r, got])
was = row("buses", "b-1")
r = edit(SUP, "buses", "b-1", right(125000, 120000))
check("a supervisor sending the same is refused, and nothing moved", why(r) == [OWNERS] and row("buses", "b-1") == was, r)
sent_at = stamp()
r = push(SUP, rec("buses", dict(was[0], odometer=120000, lastServiceOdo=119000, company="Test B"), sent_at, base=was[1],
                  touched=["odometer", "lastServiceOdo", "company"]))
check("a supervisor's lower readings, without it: they go back to the stored ones, and the rest of the save lands",
      landed(r) and reads("b-1") == (125000, 124000) and row("buses", "b-1")[0]["company"] == "Test B", r)
check("  ...above the stamp it came with, so that phone hears it", row("buses", "b-1")[1] > sent_at)
r = edit(SUP, "buses", "b-1", {"odometer": 125500})
check("a higher one lands, as ever", landed(r) and reads("b-1")[0] == 125500, r)

old = bus("b-2")
edit(SUP, "buses", "b-2", {"company": "Test C", "docs": [{"type": "permit", "number": "T-9"}]})
fix = right(WRONG, 125000, 124000, SVC)
r = edit(OWNER, "buses", "b-2", fix, held=old)
got = row("buses", "b-2")[0]
check("on a copy from before somebody else's save: the readings stand as sent, and that save stays",
      landed(r) and reads("b-2") == (125000, 124000) and got["company"] == "Test C" and len(got["docs"]) == 1, [r, got])
edit(SUP, "buses", "b-2", {"odometer": 125300})
was = row("buses", "b-2")
r = edit(OWNER, "buses", "b-2", fix, held=old)
check("sent again after a lost answer, and after the bus has read more: taken, and the newer reading stays",
      r["applied"] == 1 and not r["refused"] and reads("b-2") == (125300, 124000), [r, reads("b-2")])
say = {"id": ["pageb", 1], "was": {}, "back": {}, "over": []}
old = bus("b-3")
r = edit(OWNER, "buses", "b-3", fix, sending=say)
was = row("buses", "b-3")
r2 = edit(OWNER, "buses", "b-3", fix, held=old, sending=dict(say, id=["pageb", 2], was={f: ["pageb", 1] for f in fix}))
check("  ...and where the phone says which sending it is, nothing is left of the second", landed(r) and landed(r2)
      and row("buses", "b-3") == was, [r, r2])

old = bus("b-4")
edit(SUP, "buses", "b-4", {"odometer": 1250300})
was = row("buses", "b-4")
for held, how in ((old, "on the copy from before it"), (was, "on the newest copy, its number the one from before")):
    r = edit(OWNER, "buses", "b-4", right(WRONG, 125000), held=held)
    check("the reading moved while the sheet was open, sent %s: refused, saying so, nothing moved" % how,
          why(r) == [MOVED] and row("buses", "b-4") == was, r)
r = push(OWNER, rec("buses", dict(was[0], odometer=125000, odoFix={"at": 1}), base=was[1], touched=["odometer", "odoFix"]))
check("a correction that does not say what was wrong is refused the same", why(r) == [MOVED], r)

twice = lambda: dict(right(5120, 4900), odoFix={"was": 5120, "wasBefore": [WRONG], "svcWas": None, "at": stamp()})
for first, how in ((False, "never came here"), (True, "came, and its answer did not")):
    rid = "b-t%d" % first
    old = bus(rid, lastServiceOdo=4000)
    if first:
        edit(OWNER, "buses", rid, right(WRONG, 5120), held=old)
    r = edit(OWNER, "buses", rid, twice(), held=old)
    check("corrected once more on a phone with no signal, where the first %s: the last one stands" % how,
          landed(r) and reads(rid) == (4900, 4000), [r, reads(rid)])
old = bus("b-t2")
edit(SUP, "buses", "b-t2", {"odometer": 1250300})
r = edit(OWNER, "buses", "b-t2", twice(), held=old)
check("  ...and refused all the same when the bus has read something else since", why(r) == [MOVED] and reads("b-t2")[0] == 1250300, r)

day = lambda n: 1766600000000 + n * 86400000
served = lambda km, n: {"lastServiceOdo": km, "lastServiceDate": day(n), "odometer": km, "odometerAt": stamp()}
high = dict(odometer=125000, lastServiceOdo=SVC, lastServiceDate=day(1))
old = bus("b-s1", **high)
r = edit(SUP, "buses", "b-s1", served(125400, 5))
check("a last service written above anything the bus has read, and the supervisor's service after it: that one stands",
      landed(r) and reads("b-s1") == (125400, 125400), [r, reads("b-s1")])
r = push(SUP, rec("buses", dict(old[0], company="Test S")))
check("  ...and the oldest app does not bring the wrong one back", landed(r) and reads("b-s1") == (125400, 125400), [r, reads("b-s1")])
bus("b-s2", **high)
r = edit(SUP, "buses", "b-s2", served(124000, 0))
check("  ...a service of a day before it does not", landed(r) and reads("b-s2") == (125000, SVC), [r, reads("b-s2")])
bus("b-s3", odometer=SVC, lastServiceOdo=SVC, lastServiceDate=day(1))
r = edit(SUP, "buses", "b-s3", served(125400, 5))
check("  ...nor one below a last service that the bus has read since: the higher one stands, as ever",
      landed(r) and reads("b-s3") == (SVC, SVC), [r, reads("b-s3")])
bus("b-s4", **high)
r = edit(SUP, "buses", "b-s4", {"lastServiceOdo": 125000})
check("  ...nor a lower reading alone, with no day of a service", landed(r) and reads("b-s4") == (125000, SVC), [r, reads("b-s4")])

bus("b-5")
before = row("buses", "b-5")[0]                       # as the oldest app still has it
edit(OWNER, "buses", "b-5", right(WRONG, 125000, 124000, SVC))
fixed = row("buses", "b-5")[0]
r = push(SUP, rec("buses", dict(before, company="Test D")))
got = row("buses", "b-5")[0]
check("the oldest app sends the bus whole from before: neither wrong number comes back, and what it changed lands",
      landed(r) and reads("b-5") == (125000, 124000) and got["company"] == "Test D", [r, got])
check("  ...the day of the reading and what was wrong stay with it",
      (got.get("odometerAt"), got.get("odoFix")) == (fixed["odometerAt"], fixed["odoFix"]), got)
r = push(OWNER, rec("buses", dict(before, company="Test E", odometerAt=fixed["odometerAt"] + 60000)))
check("  ...and again after that, from a phone whose clock is a minute ahead: neither the number nor its day",
      landed(r) and reads("b-5") == (125000, 124000) and row("buses", "b-5")[0]["odometerAt"] == fixed["odometerAt"], r)
bus("b-6")
first = row("buses", "b-6")[0]                        # the oldest app from before both corrections, and from between them
edit(OWNER, "buses", "b-6", right(WRONG, 215000, 214000, SVC))
between = row("buses", "b-6")[0]
edit(OWNER, "buses", "b-6", right(215000, 125000, 124000, 214000))
for held, how in ((first, "the first wrong number"), (between, "the one put in its place")):
    r = push(SUP, rec("buses", dict(held, company="Test F")))
    check("corrected twice, and the oldest app sends the bus whole with %s: it does not come back" % how,
          landed(r) and reads("b-6") == (125000, 124000) and row("buses", "b-6")[0]["company"] == "Test F", [r, row("buses", "b-6")[0]])
was = row("buses", "b-6")
r = push(SUP, rec("buses", dict(was[0], odoWrong={}), base=was[1], touched=["odoWrong"]))
check("  ...and no phone writes which numbers were wrong", landed(r) and row("buses", "b-6")[0].get("odoWrong") == was[0].get("odoWrong"), [r, row("buses", "b-6")[0]])
c = S.db()
said = [json.loads(x[0]) for x in c.execute("SELECT fields FROM changelog WHERE recid='b-6'").fetchall()]
c.close()
check("  ...nor is that in the change log", said and not any("odoWrong" in x for x in said), said)
r = push(SUP, rec("buses", dict(before, odometer=125400, lastServiceOdo=None)))
check("a right, higher reading from it lands", landed(r) and reads("b-5") == (125400, 124000), reads("b-5"))
r = push(SUP, rec("buses", dict(row("buses", "b-5")[0], odoFix={"was": 125400, "svcWas": None, "at": 1})))
check("a whole copy does not say what was wrong: that stays the owner's", landed(r)
      and row("buses", "b-5")[0]["odoFix"] == fixed["odoFix"], [r, row("buses", "b-5")[0]["odoFix"]])
r = edit(SUP, "buses", "b-5", {"odometer": WRONG})
check("somebody who names that very number again is believed: it is a reading", landed(r) and reads("b-5")[0] == WRONG, r)
c = S.db()
line = [json.loads(x[0]) for x in c.execute("SELECT fields FROM changelog WHERE recid='b-1' ORDER BY at, id").fetchall()
        if "odometer" in x[0] and json.loads(x[0]).get("odometer", [None])[0] == WRONG]
c.close()
check("the change log has both numbers of the correction", len(line) == 1 and line[0]["odometer"] == [WRONG, 125000]
      and line[0]["lastServiceOdo"] == [SVC, 124000] and "odoFix" not in line[0], line)

print("\nR6b. The same new supplier typed on two phones")


def shop(rid, name, **more):
    return dict({"id": rid, "name": name, "category": "", "isRepairVendor": False, "phone": "", "email": "", "gstin": "",
                 "city": "", "notes": "", "createdAt": stamp()}, **more)


def live(name):
    c = S.db()
    got = [json.loads(x[0]) for x in c.execute("SELECT data FROM records WHERE store='vendors'").fetchall()]
    c.close()
    return sorted(v["id"] for v in got if not v.get("_deleted") and " ".join(v["name"].split()).lower() == name)


def sent(d, n, page="pagec", at=None, was=()):
    """A supplier as Next sends it the first time: every field named, and which sending it is."""
    return rec("vendors", d, at, base=0, touched=sorted(set(d) - {"id"}),
               sending={"id": [page, n], "was": {f: [page, 1] for f in was}, "back": {}, "over": []})


a = shop("v-a", "Test Tyre House", phone="9000000011", city="Jaipur")
b = shop("v-b", "  test  TYRE house ", phone="9000000022", gstin="08TEST0000T1Z5", notes="closed on Sunday")
first_b = sent(b, 1)
r1, r2 = push(STORE, sent(a, 1, "paged")), push(STORE2, first_b)
got, at, _ = row("vendors", "v-b")
check("two phones each make one, capitals and spaces apart: both taken, one live supplier, the first",
      landed(r1) and landed(r2) and live("test tyre house") == ["v-a"], [r1, r2, live("test tyre house")])
check("  ...the second is stored as deleted, and says which one it is",
      {k: v for k, v in got.items() if k[0] != "_" and k != "updatedAt"} == {"id": "v-b", "name": b["name"], "sameAs": "v-a"}
      and got["_deleted"] is True, got)
check("  ...above the stamp it came with, so its phone takes it", at > first_b["updatedAt"] and got["updatedAt"] == at, [at, first_b["updatedAt"]])
v, v_at, v_rev = row("vendors", "v-a")
check("  ...and what only it knew is on the first, which keeps what it had; the number that is another is in the notes",
      (v["phone"], v["gstin"], v["city"], v["notes"]) == ("9000000011", b["gstin"], "Jaipur", b["notes"] + " \u00b7 9000000022"), v)
check("  ...with a new stamp and a new place in the pull, so every phone hears it", v["updatedAt"] == v_at > a["createdAt"]
      and v_rev > 0 and any(x["id"] == "v-a" and x["data"]["gstin"] == b["gstin"] for x in S.pull(v_rev - 1, actor=STORE)["records"]))
c = S.db()
lines = [(x[0], json.loads(x[1])) for x in c.execute(
    "SELECT action, fields FROM changelog WHERE store='vendors' AND recid IN ('v-a','v-b') ORDER BY at, id").fetchall()]
c.close()
check("  ...and the change log has the one made, and what was filled in", sorted(x[0] for x in lines) == ["add", "edit"]
      and sorted(next(x[1] for x in lines if x[0] == "edit")) == ["gstin", "notes"], lines)
was = row("vendors", "v-a"), row("vendors", "v-b")
for how, again in (("the same request", first_b), ("a second sending of it", sent(b, 2, at=first_b["updatedAt"], was=first_b["touched"])),
                   ("whole, as an older phone does", rec("vendors", b, first_b["updatedAt"]))):
    r = push(STORE2, again)
    check("sent again after a lost answer, %s: taken, and nothing is stored" % how,
          landed(r) and (row("vendors", "v-a"), row("vendors", "v-b")) == was, r)
r = push(STORE2, rec("vendors", dict(b, phone="9000000033")))
v = row("vendors", "v-a")[0]
check("changed again on that phone before it heard: folded again, above the later stamp", landed(r)
      and row("vendors", "v-b")[1] > was[1][1] and live("test tyre house") == ["v-a"] and v["phone"] == "9000000011"
      and v["notes"] == b["notes"] + " \u00b7 9000000022 \u00b7 9000000033", [r, v])
r = push(STORE2, rec("vendors", dict(b, name="Test Rim House")))
got = row("vendors", "v-b")[0]
check("given another name there: a supplier of its own, and no longer said to be the other",
      landed(r) and live("test rim house") == ["v-b"] and "sameAs" not in got, [r, got])
r = push(STORE, sent(shop("v-c", "Test Tyre Home"), 1, "pagee"))
check("another name is another supplier", landed(r) and live("test tyre home") == ["v-c"] and live("test tyre house") == ["v-a"], r)
r = push(STORE, rec("vendors", shop("v-d", "", phone="1")), rec("vendors", shop("v-e", " ", phone="2")))
check("two without a name stay two", landed(r) and live("") == ["v-d", "v-e"], r)
r = push(OWNER, rec("vendors", shop("vend-77", "Test Tyre House", extId="77")))
check("one from the supplier list, with that list's id, is left alone", landed(r) and live("test tyre house") == ["v-a", "vend-77"], r)
r = push(SUP, rec("vendors", dict(row("vendors", "vend-77")[0], phone="9000000044")))
r2 = edit(STORE, "vendors", "v-c", {"name": "test tyre house"})
check("two that are here already stay two: one edited, one given the other's name", landed(r) and landed(r2)
      and live("test tyre house") == ["v-a", "v-c", "vend-77"], [r, r2])
r = push(STORE, sent(shop("v-f", "Test Tyre House"), 1, "pagef"))
check("a new one beside such doubles is folded into the oldest", landed(r) and row("vendors", "v-f")[0].get("sameAs") == "v-a", r)
push(OWNER, rec("vendors", shop("v-g", "Test Oil Depot")))
push(OWNER, rec("vendors", dict(row("vendors", "v-g")[0], _deleted=True)))
r = push(STORE, sent(shop("v-h", "Test Oil Depot"), 1, "pageg"))
check("a deleted supplier's name can be used again", landed(r) and live("test oil depot") == ["v-h"], r)
r = push(STORE, rec("vendors", shop("v-i", "Test Belts")), rec("vendors", shop("v-j", "TEST BELTS", phone="9000000055")))
check("both in one push: one supplier, with the phone number", landed(r) and live("test belts") == ["v-i"]
      and row("vendors", "v-i")[0]["phone"] == "9000000055", r)
push(STORE, rec("vendors", shop("v-k", "Test Paints", city="Jaipur", email="", notes="ring first")))
r = push(SUP, rec("vendors", shop("v-l", "Test Paints", city=" JAIPUR ", email="bills@paints.example", category="Paint", phone="90000 00066", notes="ring first")))
v = row("vendors", "v-k")[0]
check("the second is the fuller one: its group, e-mail and phone are taken, and nothing is noted that is the same", landed(r) and live("test paints") == ["v-k"]
      and [v[f] for f in ("category", "email", "phone", "city", "notes")] == ["Paint", "bills@paints.example", "90000 00066", "Jaipur", "ring first"], [r, v])
r = push(STORE, rec("vendors", shop("v-m", "Test Paints", phone="+91 9000000066", notes="shut on Monday")))
v = row("vendors", "v-k")[0]
check("  ...the same number written another way is the same; another note is kept beside the first", landed(r) and live("test paints") == ["v-k"]
      and v["notes"] == "ring first \u00b7 shut on Monday", [r, v])

push(STORE, rec("vendors", shop("v-n", "Test Motors", gstin="08AAAAA0000A1Z5")))
r = push(SUP, rec("vendors", shop("v-o", "Test Motors", gstin="27BBBBB0000B1Z5")))
check("two of one name with two tax numbers are two shops", landed(r) and live("test motors") == ["v-n", "v-o"], r)
r = push(STORE2, rec("vendors", shop("v-p", "TEST motors", gstin=" 27bbbbb 0000B1Z5 ")), rec("vendors", shop("v-q", "Test Motors")))
check("  ...a third with the number of one of them is that one; one without goes to the oldest", landed(r) and live("test motors") == ["v-n", "v-o"]
      and row("vendors", "v-p")[0]["sameAs"] == "v-o" and row("vendors", "v-q")[0]["sameAs"] == "v-n", [r, row("vendors", "v-p"), row("vendors", "v-q")])


def of(rid):
    return (row("purchases", rid)[0] or {}).get("vendorId")


push(STORE, rec("vendors", shop("v-r", "Test Glass")))
early = bill("g-0", supplier="Test Glass", vendorId="v-s", amount=700)
r = push(STORE2, rec("purchases", early))
check("a bill that comes before its supplier keeps the id it has", landed(r) and of("g-0") == "v-s", [r, of("g-0")])
b1 = bill("g-1", supplier="Test Glass", vendorId="v-s", amount=900)
sent_1 = rec("purchases", b1, base=0, touched=sorted(set(b1) - {"id"}))
at_0 = row("purchases", "g-0")[1]
r = push(STORE2, sent(shop("v-s", "Test Glass"), 1, "pageh"), sent_1)
check("a supplier is folded, and its bills go with it: the one in the same push, and the one from before", landed(r) and (of("g-0"), of("g-1")) == ("v-r", "v-r"), [r, of("g-0"), of("g-1")])
check("  ...above the stamps they had, so that every phone hears it", row("purchases", "g-0")[1] > at_0 and row("purchases", "g-1")[1] > sent_1["updatedAt"], [row("purchases", "g-0"), row("purchases", "g-1")])
was = row("purchases", "g-1")
r = push(STORE2, sent_1)
check("  ...sent again after a lost answer: taken, nothing stored", landed(r) and row("purchases", "g-1") == was, r)
r = push(STORE2, rec("purchases", bill("g-2", supplier="Test Glass", vendorId="v-s", amount=300)))
check("one that comes later, its picture having taken its time, goes there too", landed(r) and of("g-2") == "v-r", [r, of("g-2")])
old = (dict(row("purchases", "g-2")[0], vendorId="v-s"), row("purchases", "g-2")[1])
r = edit(SUP, "purchases", "g-2", paid(SUP), held=old)
r2 = push(SUP, rec("purchases", dict(row("purchases", "g-1")[0], vendorId="v-s", **paid(SUP))))
check("marked paid on a copy with the old id, by a phone that names its change and by one that sends it whole: paid, and still the first one's",
      landed(r) and landed(r2) and [(of(x), row("purchases", x)[0]["paymentStatus"]) for x in ("g-1", "g-2")] == [("v-r", "paid")] * 2, [r, r2, row("purchases", "g-2")])
push(STORE, rec("vendors", shop("v-w", "Test Wipers", gstin="08AAAAA0000A1Z5")))
push(STORE2, rec("vendors", shop("v-x", "Test Wipers")), rec("purchases", bill("g-8", supplier="Test Wipers", vendorId="v-x", amount=50000)))
r = push(STORE2, rec("vendors", shop("v-x", "Test Wipers", gstin="27BBBBB0000B1Z5")), rec("purchases", bill("g-9", supplier="Test Wipers", vendorId="v-x")))
v = row("vendors", "v-w")[0]
check("a folded one is given another tax number on a phone that has not heard: it stays with the one that has its bills, the number in the notes",
      landed(r) and live("test wipers") == ["v-w"] and (of("g-8"), of("g-9")) == ("v-w", "v-w")
      and (v["gstin"], v["notes"]) == ("08AAAAA0000A1Z5", "27BBBBB0000B1Z5"), [r, v, row("vendors", "v-x")])
edit(OWNER, "vendors", "v-w", {"name": "Test Wipers and Blades"})
r = push(STORE2, rec("vendors", shop("v-x", "Test Wipers", phone="9000000077")))
v = row("vendors", "v-w")[0]
check("  ...the first one's name put right in between: it stays there too, and its phone number is not lost",
      landed(r) and live("test wipers") == [] and row("vendors", "v-x")[0].get("sameAs") == "v-w" and v["phone"] == "9000000077", [r, v])
r = push(STORE2, rec("vendors", dict(shop("v-x", "Test Wipers"), _deleted=True)))
r2 = push(STORE2, rec("purchases", bill("g-10", supplier="Test Wipers", vendorId="v-x", amount=9000)))
check("  ...taken away on that phone: a bill that waited for its picture is still the first one's", landed(r) and landed(r2) and of("g-10") == "v-w"
      and live("test wipers and blades") == ["v-w"], [r, r2, of("g-10"), row("vendors", "v-x")])
edit(OWNER, "vendors", "v-r", {"name": "Test Glass and Mirrors"})
r = push(STORE2, sent(shop("v-t", "Test Glass and mirrors"), 1, "pagei"), rec("purchases", bill("g-3", supplier="Test Glass", vendorId="v-s")))
check("the first one's name put right: a later bill of the folded one is still its own", landed(r) and of("g-3") == "v-r", [r, of("g-3")])
push(OWNER, rec("vendors", dict(row("vendors", "v-r")[0], _deleted=True)))
push(STORE, rec("vendors", shop("v-u", "Test Lamps")))
push(STORE, rec("vendors", dict(shop("v-v", "Test Lamps"))))
r = push(STORE, rec("purchases", bill("g-4", supplier="Test Glass", vendorId="v-r")), rec("purchases", bill("g-5", supplier="X", vendorId=None)),
         rec("purchases", bill("g-6", supplier="X", vendorId=7)), rec("purchases", bill("g-7", supplier="X", vendorId="v-nobody")))
check("a supplier that was deleted, none, or one nobody has: the bill keeps what it says", landed(r) and [of("g-%d" % i) for i in (4, 5, 6, 7)] == ["v-r", None, 7, "v-nobody"], r)
r = push(OWNER, rec("vendors", dict(row("vendors", "v-j")[0], sameAs="v-zz", name="Test Hoses", _deleted=False)))
check("a phone does not say what a supplier was folded into", landed(r) and "sameAs" not in row("vendors", "v-j")[0], r)

print("\nA part that was deleted, and a phone that has not heard of it")
PART_GONE = "this part was deleted, so the change to it was not saved"


def part(rid, **more):
    d = dict({"id": rid, "name": "Test belt", "partNo": "SR-" + rid, "unit": "pc", "qty": 10, "minQty": 2, "unitCost": 500, "rack": "A1"}, **more)
    assert landed(push(OWNER, rec("parts", d)))
    return row("parts", rid)


held = part("p-gone")
check("the owner deletes it", landed(push(OWNER, rec("parts", dict(held[0], _deleted=True)))) and row("parts", "p-gone")[0]["_deleted"] is True)
was = row("parts", "p-gone")
r = push(STORE, rec("parts", dict(held[0], rack="B2")))
check("another shelf typed on a phone that still has it: not taken, and said", why(r) == [PART_GONE] and row("parts", "p-gone") == was, r)
at = stamp()
r = push(STORE, rec("parts", dict(held[0], minQty=5, levelAt=at), upd=at, lines=1))
check("a reorder level, the same", why(r) == [PART_GONE] and row("parts", "p-gone") == was, r)
at = stamp()
r = push(STORE, rec("ledger", {"id": "l-gone", "partId": "p-gone", "type": "out", "qty": 2, "at": at, "by": STORE["id"]}, upd=at, lines=1),
         rec("parts", dict(held[0], qty=8), upd=at, lines=1))
check("two handed out: the entry is kept, the part stays deleted", why(r) == [PART_GONE] and r["applied"] == 1 and row("parts", "p-gone") == was
      and row("ledger", "l-gone")[0]["qty"] == 2, r)
r = push(OWNER, rec("parts", dict(held[0], rack="B2")))
check("nor does the owner's own phone bring it back unheard", why(r) == [PART_GONE] and row("parts", "p-gone") == was, r)
r = push(OWNER, rec("parts", dict(was[0], _deleted=False)))
check("one who says so does", landed(r) and not row("parts", "p-gone")[0].get("_deleted") and row("parts", "p-gone")[0]["rack"] == "A1", r)
check("and then it is a part again", landed(push(STORE, rec("parts", dict(row("parts", "p-gone")[0], rack="C3")))) and row("parts", "p-gone")[0]["rack"] == "C3")

print("\nR3. A report that was taken back, and a job card made from it on a phone that had not heard")
DRIVER = {"id": "u-dr", "role": "driver", "name": "Test Driver"}


def report(rid):
    push(DRIVER, rec("driverreports", {"id": rid, "driverId": "d-t", "busId": "b-1", "problem": "Horn", "photo": "", "status": "open", "at": stamp()}))
    return row("driverreports", rid)[0]


def answer(held, job):
    """answerReport() of the job card form."""
    at = stamp()
    return rec("driverreports", dict(held, status="addressed", jobId=job, resolvedAt=at), at)


held = report("r-1")
card = answer(held, "j-1")
back = rec("driverreports", dict(held, status="cancelled", resolvedAt=stamp()))
r = push(DRIVER, back)
check("taken back by its driver", landed(r) and row("driverreports", "r-1")[0]["status"] == "cancelled", r)
r = push(SUP, card)
got, at, _ = row("driverreports", "r-1")
check("the card was made before that and comes after it: the report is answered by it, and both phones hear so",
      landed(r) and (got["status"], got.get("jobId")) == ("addressed", "j-1") and at > card["updatedAt"], [r, got])
was = row("driverreports", "r-1")
r = push(SUP, card)
check("  ...sent again after a lost answer: taken, nothing stored", landed(r) and row("driverreports", "r-1") == was, r)
r = push(DRIVER, back)
check("  ...and the driver's phone, sending again that it was taken back, hears that it is being dealt with",
      why(r) == ["this report is already being dealt with"] and row("driverreports", "r-1") == was, r)
held = report("r-2")
other, card = answer(held, "j-3"), dict(answer(held, "j-4"))
push(SUP, dict(card, updatedAt=stamp()))
r = push(OWNER, other)
check("two cards from one report, no signal: the older answer is told so, as ever", why(r) == ["stale"] and row("driverreports", "r-2")[0]["jobId"] == "j-4", [r, row("driverreports", "r-2")])
held = report("r-3")
early = rec("driverreports", dict(held, problem="Horn and lamp"))
push(DRIVER, rec("driverreports", dict(held, status="cancelled", resolvedAt=stamp())))
r = push(SUP, early)
check("an older copy that does not answer it does not bring it back", why(r) == ["stale"] and row("driverreports", "r-3")[0]["status"] == "cancelled", r)
r = push(STORE, dict(answer(held, "j-5"), updatedAt=early["updatedAt"]))
check("nor does somebody who does not make cards from reports", not landed(r) and row("driverreports", "r-3")[0]["status"] == "cancelled", r)

filed = rec("driverreports", {"id": "r-4", "driverId": "d-t", "busId": "b-1", "problem": "Wiper", "photo": "", "status": "open", "at": stamp()})
push(DRIVER, filed)
push(SUP, answer(row("driverreports", "r-4")[0], "j-6"))
was = row("driverreports", "r-4")
r = push(DRIVER, filed)
check("filed on a bad line and sent again after its job card was made: taken, nothing stored, and nobody is told anything", landed(r) and row("driverreports", "r-4") == was, r)
r = push(DRIVER, rec("driverreports", dict(filed["data"], problem="Wiper and horn"), filed["updatedAt"]))
check("  ...but not with other words in it", why(r) == ["this report is already being dealt with"] and row("driverreports", "r-4") == was, r)

print("\nR2. A person changes their own PIN with the one they use now")
from http.server import ThreadingHTTPServer  # noqa: E402

srv = ThreadingHTTPServer(("127.0.0.1", 0), S.Handler)
threading.Thread(target=srv.serve_forever, daemon=True).start()
BASE = "http://127.0.0.1:%d" % srv.server_address[1]
NOT_RIGHT, SAY_IT, ANOTHER = "the PIN you use now is not right", "type the PIN you use now as well", "choose a different PIN"


def http(path, body=None, token=None):
    head = {"Content-Type": "application/json", **({"Authorization": "Bearer " + token} if token else {})}
    q = urllib.request.Request(BASE + path, json.dumps(body).encode() if body is not None else None, head)
    try:
        with urllib.request.urlopen(q, timeout=20) as a:
            return a.status, json.loads(a.read())
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read())


USED = set()


def new_pin():
    while True:
        p = S.random_pin()
        if p not in USED:
            USED.add(p)
            return p


def person(role):
    pin = new_pin()
    uid = S.create_user("Test %s %d" % (role, len(USED)), role, pin)["id"]
    return uid, pin, sign_in(uid, pin)[1].get("token")


def sign_in(uid, pin):
    return http("/auth/login", {"userId": uid, "pin": pin})


def opens(token):
    return http("/pull?since=999999999", token=token)[0]


said = io.StringIO()
with contextlib.redirect_stdout(said), contextlib.redirect_stderr(said):
    out = []
    for role in ("driver", "store", "owner"):
        uid, pin, tok = person(role)
        two = new_pin()
        out.append((role, uid, pin, tok, two, {
            "none": http("/auth/setpin", {"pin": two}, tok), "none, named": http("/auth/setpin", {"userId": uid, "pin": two}, tok),
            "wrong": http("/auth/setpin", {"old": new_pin(), "pin": two}, tok), "still": (sign_in(uid, two)[0], opens(tok)),
            "right": http("/auth/setpin", {"old": pin, "pin": two}, tok)}))
for role, uid, pin, tok, two, got in out:
    check("%s: without the PIN they use now, their own id named or not: 400, saying so" % role,
          got["none"] == got["none, named"] == (400, {"error": SAY_IT}), [got["none"], got["none, named"]])
    check("%s: with a wrong one: 403, not 401, which would sign the phone out" % role, got["wrong"] == (403, {"error": NOT_RIGHT}), got["wrong"])
    check("  ...the PIN is as it was, and the session goes on", got["still"] == (401, 200), got["still"])
    st, b = got["right"]
    check("%s: with the right one: ok, and a token" % role, st == 200 and b.get("ok") is True and set(b) == {"ok", "token"}, st)
    check("  ...the new token opens /pull, the old one does not", (opens(b.get("token")), opens(tok)) == (200, 401), [opens(b.get("token")), opens(tok)])
    check("  ...the new PIN signs in, the old one does not", (sign_in(uid, two)[0], sign_in(uid, pin)[0]) == (200, 401))
c = S.db()
rows = [json.loads(r[0]) for r in c.execute("SELECT fields FROM changelog WHERE recid=? AND action='edit'", (out[0][1],)).fetchall()]
c.close()
check("the change log says that it changed, once, and not to what", rows == [{"pin": [None, "(changed)"]}], rows)
check("no PIN is in what the server printed", not [p for p in USED if p in said.getvalue()], "one is")

uid, pin, tok = person("driver")
two = new_pin()
for n in range(S.MAX_FAILS + 1):
    r = http("/auth/setpin", {"old": pin, "pin": S.CREW_DEFAULT_PIN}, tok)
check("the old shared PIN as the new one: 400, however often, and never a try", r == (400, {"error": ANOTHER}), r)
got = [http("/auth/setpin", {"old": new_pin(), "pin": two}, tok) for _ in range(S.MAX_FAILS)]
check("%d wrong ones are each answered 403" % S.MAX_FAILS, [g[0] for g in got] == [403] * S.MAX_FAILS, got)
st, b = http("/auth/setpin", {"old": pin, "pin": two}, tok)
check("the next is told to wait, the right PIN or not, and for how long",
      st == 429 and 0 < b.get("retryAfterSec", 0) <= S.LOCK_WINDOW + 1, [st, b])
check("  ...and the sign-in is closed for as long: one count for both", sign_in(uid, pin)[0] == 429)
check("  ...with the PIN as it was and the session open", S.pin_is(uid, pin) and opens(tok) == 200)

uid, pin, tok = person("store")
two = new_pin()
for _ in range(S.MAX_FAILS - 1):
    sign_in(uid, new_pin())
st, b = http("/auth/setpin", {"old": pin, "pin": two}, tok)
check("after four wrong sign-ins the right PIN changes it, and the count starts again",
      st == 200 and [sign_in(uid, new_pin())[0] for _ in range(2)] == [401, 401], st)

uid, pin, tok = person("mechanic")
mine, theirs, real = new_pin(), new_pin(), S.hash_pin


def hash_and_meanwhile(salt, p):
    """Another container changes the PIN after this one has found the old PIN right and before it has written."""
    if p == mine:
        d = sqlite3.connect(os.environ["DB_PATH"])
        d.execute("UPDATE users SET salt='s-other', pin_hash=? WHERE id=?", (real("s-other", theirs), uid))
        d.commit()
        d.close()
    return real(salt, p)


S.hash_pin = hash_and_meanwhile
try:
    r = http("/auth/setpin", {"old": pin, "pin": mine}, tok)
finally:
    S.hash_pin = real
check("two changes at once: the second reads that the PIN is not right, and the first stands",
      r == (403, {"error": NOT_RIGHT}) and S.pin_is(uid, theirs), r)

boss, _pin, tok = person("owner")
uid, pin, theirs = person("driver")
two = new_pin()
r = http("/auth/setpin", {"userId": uid, "pin": two}, tok)
check("a PIN made for somebody else asks for none, and hands nobody a token: as before",
      r == (200, {"ok": True}) and S.pin_is(uid, two) and opens(theirs) == 401, r)
r = http("/auth/setpin", {"userId": boss, "old": two, "pin": new_pin()}, sign_in(uid, two)[1].get("token"))
check("a driver with a PIN in `old` cannot make one for the owner", r[0] == 403 and S.pin_is(boss, _pin), r)
srv.shutdown()

print("\n%s" % ("all passed" if not FAILS else "%d FAILED: %s" % (len(FAILS), "; ".join(FAILS))))
sys.exit(1 if FAILS else 0)
