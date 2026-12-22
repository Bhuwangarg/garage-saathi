#!/usr/bin/env python3
"""A part's reorder level and a trip's close, as the server takes them (contract 4.4, `parts` and `trips`).

test_level_and_close.js runs both through real phones. Here is what no phone of ours sends, or not in a way a check
there could tell apart: whose name a close has when the phone says another, a level dated in the future, a level that
is no time at all, a count whose request lands behind a later one's, a driver's own close, and what each of these leaves
in the stock moves.

    /usr/bin/python3 test_level_and_close.py
"""
import json
import os
import sqlite3
import sys
import tempfile

os.environ["DB_PATH"] = tempfile.mktemp(suffix=".db")
os.environ.pop("ENABLE_DEMO_SEED", None)
for _k in ("DATABASE_URL", "TURSO_URL", "TURSO_DATABASE_URL"):
    os.environ.pop(_k, None)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import sync_server as S  # noqa: E402

FAILS = []
OWNER, SUP, STORE = ({"id": "u-" + r, "name": r, "role": r} for r in ("owner", "supervisor", "store"))
DRIVER = {"id": "u-drv", "name": "driver", "role": "driver"}
NOW = S.now_ms()


def check(label, cond, detail=""):
    print("  %s  %s" % ("ok " if cond else "FAIL", label))
    if not cond:
        if detail:
            print("        " + str(detail))
        FAILS.append(label)


def push(actor, store, rid, data, at):
    return S.push([{"store": store, "id": rid, "updatedAt": at, "data": dict(data, id=rid)}], actor)


def row(store, rid):
    c = sqlite3.connect(S.DB)
    r = c.execute("SELECT data,updatedAt FROM records WHERE store=? AND id=?", (store, rid)).fetchone()
    c.close()
    return dict(json.loads(r[0]), stamp=r[1]) if r else None


def moves():
    c = sqlite3.connect(S.DB)
    r = [json.loads(d) for d, in c.execute("SELECT data FROM records WHERE store='stockmoves'")]
    c.close()
    return r


PART = {"name": "Pad", "unit": "pc", "qty": 10, "reorderLevel": 2, "unitCost": 100}

print("a part's reorder level")
push(OWNER, "parts", "p1", PART, NOW - 9000)
push(STORE, "parts", "p1", dict(PART, qty=6), NOW - 8000)               # a count with no stock line: one move, unexplained
before = len(moves())
at = NOW - 7000
r = push(SUP, "parts", "p1", dict(PART, reorderLevel=5, levelAt=at), at)
p = row("parts", "p1")
check("set on an old copy it is taken, and the count is left", r["applied"] == 1 and (p["qty"], p["reorderLevel"], p["levelAt"]) == (6, 5, at), p)
check("the record goes out under a later stamp, so the phone that sent it takes the count", p["stamp"] > at and p["updatedAt"] == p["stamp"], p)
check("and no stock move is written for it", len(moves()) == before, moves())

p0 = row("parts", "p1")
r = push(SUP, "parts", "p1", dict(PART, reorderLevel=5, levelAt=at), at)
check("sent again it changes nothing", r["applied"] == 1 and row("parts", "p1") == p0, [r, p0, row("parts", "p1")])

far = NOW + 3 * 86400000
r = push(SUP, "parts", "p1", dict(PART, reorderLevel=7, levelAt=far), far)
p = row("parts", "p1")
check("one dated three days ahead is brought down to now, with its record, and is still a level alone",
      (p["qty"], p["reorderLevel"]) == (6, 7) and p["levelAt"] < NOW + 60000 and p["stamp"] < NOW + 60000, p)
r = push(OWNER, "parts", "p1", dict(PART, reorderLevel=8, levelAt=S.now_ms() + 5), S.now_ms() + 5)
check("so the next level set by somebody else is taken", row("parts", "p1")["reorderLevel"] == 8, row("parts", "p1"))

last, t = row("parts", "p1"), row("parts", "p1")["stamp"]
for odd in (True, "soon", -5, 1.5, None, [1], {"at": 1}):
    t += 10                                 # the phone's clock goes on, whatever the record's stamp does
    push(STORE, "parts", "p1", dict(PART, qty=4, reorderLevel=1, levelAt=odd), t)
    p = row("parts", "p1")
    check("a level whose time is %s counts as set at no time: the stored one stands, the rest is taken" % json.dumps(odd),
          (p["qty"], p["reorderLevel"], p["levelAt"]) == (4, 8, last["levelAt"]), p)

t += 10
push(STORE, "parts", "p1", dict(PART, qty=3, reorderLevel=9, levelAt=t - 1), t)
p = row("parts", "p1")
check("a newer level beside another change goes in whole with it", (p["qty"], p["reorderLevel"], p["levelAt"]) == (3, 9, t - 1), p)

r = push(STORE, "parts", "p2", dict(PART, levelAt=NOW - 10), NOW - 10)
check("a part that is not there yet is stored whole", r["applied"] == 1 and row("parts", "p2")["qty"] == 10)

print("a level set alone, and the counts made before it")
T = NOW - 6000
push(STORE, "parts", "p3", PART, T)
push(OWNER, "parts", "p3", dict(PART, reorderLevel=8, levelAt=T + 2000), T + 2000)
p = row("parts", "p3")
check("the time of the last count stays beside the record's own", p["wholeAt"] == T and p["stamp"] >= T + 2000, p)
r, was = push(STORE, "parts", "p3", dict(PART, qty=6), T + 1000), p["stamp"]
p = row("parts", "p3")
check("an issue made before the level and sent after it is taken, under the level",
      r["applied"] == 1 and (p["qty"], p["reorderLevel"], p["wholeAt"]) == (6, 8, T + 1000), [r, p])
check("under a stamp later than both, so that every phone reads it again", p["stamp"] > was, p)
r = push(STORE, "parts", "p3", dict(PART, qty=6), T + 1000)
check("sent again it changes nothing", r["applied"] == 1 and row("parts", "p3") == p, [r, row("parts", "p3")])
r = push(SUP, "parts", "p3", dict(PART, qty=9, wholeAt=T - 5000), T + 500)
check("a count older than that one is refused, whatever its phone says the last one was", bool(r["refused"]) and row("parts", "p3") == p, r)
r = push(OWNER, "parts", "p3", {"_deleted": True}, T + 1500)
check("a delete older than the level is refused: the part was changed since", bool(r["refused"]) and not row("parts", "p3").get("_deleted"), r)
r = push(OWNER, "parts", "p3", dict(PART, reorderLevel=3, levelAt=T + 1700), T + 1700)
check("a level set before the one there is refused", bool(r["refused"]) and row("parts", "p3")["reorderLevel"] == 8, r)
at = S.now_ms() + 50
r = push(STORE, "parts", "p3", dict(PART, qty=5, reorderLevel=8, levelAt=p["levelAt"], wholeAt=at + 9999), at)
p = row("parts", "p3")
check("a count newer than the record is the last one: nothing is kept beside its stamp, nor what a phone wrote there",
      r["applied"] == 1 and p["qty"] == 5 and "wholeAt" not in p and p["stamp"] == at, p)

push(STORE, "parts", "p4", PART, T)
push(OWNER, "parts", "p4", dict(PART, reorderLevel=8, levelAt=T + 2000), T + 2000)
p = row("parts", "p4")
r = push(STORE, "parts", "p4", PART, T + 1000)                          # handed out and taken back: 10 again, and this request lands first
check("a count that is what the shelf has leaves the record as it is", r["applied"] == 1 and row("parts", "p4") == p, [r, row("parts", "p4")])
r = push(STORE, "parts", "p4", dict(PART, qty=6), T + 900)
check("and the one its person took back, landing behind it, is refused", bool(r["refused"]) and row("parts", "p4")["qty"] == 10, [r, row("parts", "p4")])

print("a trip's close")
S.push([{"store": "drivers", "id": "d1", "updatedAt": NOW - 9000, "data": {"id": "d1", "name": "Driver", "userId": "u-drv", "busId": "b1"}}], None)
TRIP = {"busId": "b1", "driverId": "d1", "allowance": 1000, "startedAt": NOW - 9000, "by": "u-owner", "status": "active",
        "expenses": [{"id": "e1", "cat": "toll", "amount": 50, "at": NOW - 8500, "by": "u-owner"}]}
push(OWNER, "trips", "t1", TRIP, NOW - 9000)
push(SUP, "trips", "t1", dict(TRIP, status="closed", closedAt=NOW - 5000, closedBy="u-owner"), NOW - 5000)
t = row("trips", "t1")
check("whoever sends it closed it, whatever name the phone wrote", t["status"] == "closed" and t["closedBy"] == "u-supervisor", t)

more = TRIP["expenses"] + [{"id": "e2", "cat": "food", "amount": 20, "at": NOW - 4000, "by": "u-owner"}]
changed = [dict(more[0], amount=5000)] + more[1:]
push(OWNER, "trips", "t1", dict(TRIP, expenses=changed, allowance=9000, driverId="d2", note="x"), NOW - 4000)
t = row("trips", "t1")
check("a later save adds its new line and nothing else: the trip, its allowance, its driver and the line there was stand",
      (t["status"], t["closedAt"], t["closedBy"], t["allowance"], t["driverId"], "note" in t) == ("closed", NOW - 5000, "u-supervisor", 1000, "d1", False)
      and [(e["id"], e["amount"]) for e in t["expenses"]] == [("e1", 50), ("e2", 20)], t)
check("and goes out under a stamp its sender takes", t["stamp"] > NOW - 4000, t)
push(OWNER, "trips", "t1", dict(TRIP, expenses=more[:1]), NOW - 3000)
check("one with fewer lines takes none away", [e["id"] for e in row("trips", "t1")["expenses"]] == ["e1", "e2"])
push(OWNER, "trips", "t1", dict(TRIP, status="closed", closedAt=NOW, closedBy="u-owner", expenses=more), NOW)
t = row("trips", "t1")
check("a second close leaves the first as it was", (t["closedAt"], t["closedBy"]) == (NOW - 5000, "u-supervisor"), t)

push(OWNER, "trips", "t2", dict(TRIP, closedBy="u-owner"), NOW - 3000)
check("an open trip has nobody's name for its close", "closedBy" not in row("trips", "t2"), row("trips", "t2"))
r = push(DRIVER, "trips", "t2", dict(TRIP, status="closed", closedAt=NOW), NOW)
t = row("trips", "t2")
check("a driver's own close has the driver's", r["applied"] == 1 and t["status"] == "closed" and t["closedBy"] == "u-drv", [r, t])
r = push(DRIVER, "trips", "t2", dict(TRIP, status="closed", closedAt=NOW, expenses=more), NOW + 10)
check("and is not changed by the driver after it, as before", bool(r["refused"]) and len(row("trips", "t2")["expenses"]) == 1, r)

os.unlink(S.DB)
print("ALL PASS" if not FAILS else "%d FAILED: %s" % (len(FAILS), "; ".join(FAILS)))
sys.exit(1 if FAILS else 0)
