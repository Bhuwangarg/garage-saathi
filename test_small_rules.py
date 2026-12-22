#!/usr/bin/env python3
"""The small rules of 22 Dec, as the server keeps them (docs/v2/plan/saathi-next-small-rules-ui.md).

R1   a supplier's bill is marked paid by the owner and the supervisors; the storekeeper enters it, unpaid.

Drives push() against a throwaway SQLite file and, where a sign-in is part of it, a real server on loopback on a
port the OS picks. PINs are made up for the run and never printed.

    /usr/bin/python3 test_small_rules.py
"""
import json
import os
import sys
import tempfile
import time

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

print("\n%s" % ("all passed" if not FAILS else "%d FAILED: %s" % (len(FAILS), "; ".join(FAILS))))
sys.exit(1 if FAILS else 0)
