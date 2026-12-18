#!/usr/bin/env python3
"""A rehired driver is judged by the crew record they hold now, not the one they left.

The server-bugs report of 17 Dec, M2. A rehire gets a new crew record and the old one stays, marked
left: rebuild_disabled_logins already counts on that ("a login linked to any live crew record stays
on"). _crew_record_for returned the first record for the login that was not deleted, whatever its
status, so when the old one came first the driver's stops at the bus they drive now were refused as
another bus's, their own trip was refused as someone else's, and their pull was narrowed to the old
bus.

What must hold:
  - a login with a left (or archived) record and an active one resolves to the active one: a stop
    at the new bus and a trip on the new record are taken, a stop at the old bus is refused, and
    the pull is narrowed to the new bus and the new record;
  - a login whose only record is left still resolves to it, as before.

The old record is written first and its id sorts first, so it comes first whichever index the query
reads. Drives push() against a throwaway SQLite file.

    /usr/bin/python3 test_crew_rehire.py
"""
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
OWNER = {"id": "u-own", "role": "owner"}
DRV = {"id": "u-d1", "role": "driver"}


def check(label, cond, detail=""):
    print("  %s  %s" % ("ok " if cond else "FAIL", label))
    if not cond:
        if detail:
            print("        " + detail)
        FAILS.append(label)


def push(actor, store, rid, data):
    return S.push([{"store": store, "id": rid, "updatedAt": S.now_ms(), "data": dict(data, id=rid)}], actor)


def crew_for(uid):
    c = S.db()
    try:
        return S._crew_record_for(c, uid) or {}
    finally:
        c.close()


def main():
    S.bootstrap()
    push(OWNER, "drivers", "crew-a-old", {"name": "D1", "userId": "u-d1", "busId": "b1", "status": "left"})
    time.sleep(0.002)
    push(OWNER, "drivers", "crew-b-new", {"name": "D1", "userId": "u-d1", "busId": "b2", "status": "active"})
    push(OWNER, "drivers", "crew-c-gone", {"name": "D2", "userId": "u-d2", "busId": "b3", "status": "left"})
    push(OWNER, "drivers", "crew-d-arch", {"name": "D3", "userId": "u-d3", "busId": "b4", "status": "archived"})
    time.sleep(0.002)
    push(OWNER, "drivers", "crew-e-now", {"name": "D3", "userId": "u-d3", "busId": "b5", "status": "active"})
    day = time.strftime("%Y-%m-%d", time.gmtime())

    print("A driver who left and was taken back")
    check("resolves to the crew record they hold now", crew_for("u-d1").get("id") == "crew-b-new",
          "resolved to %r" % crew_for("u-d1").get("id"))
    res = push(DRV, "triplog", "tl-1", {"routeId": "r2", "busId": "b2", "stopId": "s1", "day": day, "at": S.now_ms()})
    check("their stop at the bus they drive now is taken", res["applied"] == 1, "%r" % res["refused"])
    res = push(DRV, "triplog", "tl-2", {"routeId": "r1", "busId": "b1", "stopId": "s1", "day": day, "at": S.now_ms()})
    check("a stop at the bus they used to drive is refused",
          [r["reason"] for r in res["refused"]] == ["a driver can only log arrivals for their own bus"], "%r" % res)
    res = push(DRV, "trips", "tr-1", {"driverId": "crew-b-new", "busId": "b2", "status": "active",
                                      "allowance": 500, "startedAt": S.now_ms()})
    check("their own trip, on the record they hold now, is taken", res["applied"] == 1, "%r" % res["refused"])
    c = S.db()
    try:
        me = S._scoped_actor(c, DRV)
    finally:
        c.close()
    check("their pull is narrowed to the bus and the record they hold now",
          (me.get("busId"), me.get("crewId")) == ("b2", "crew-b-new"), "%r" % ((me.get("busId"), me.get("crewId")),))

    check("one whose old record was archived rather than marked left resolves to the one they hold now",
          crew_for("u-d3").get("id") == "crew-e-now", "resolved to %r" % crew_for("u-d3").get("id"))

    print("\nA driver who left and was not taken back")
    check("still resolves to the record they left, as before", crew_for("u-d2").get("id") == "crew-c-gone",
          "resolved to %r" % crew_for("u-d2").get("id"))

    print("\nRESULT: " + ("ALL PASS" if not FAILS else "%d FAILED -> %s" % (len(FAILS), FAILS)))
    return 1 if FAILS else 0


if __name__ == "__main__":
    sys.exit(main())
