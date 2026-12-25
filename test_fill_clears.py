#!/usr/bin/env python3
"""A fill correction that takes something away is stored as sent; a field a stale phone never saw is kept.

The server puts back every field a write leaves out (_merge_stale_fields): a phone that loaded a record
before a field was written must not drop that field. Next's "Edit this fill" used to take a tick off, or
empty a box, by deleting the field, so every such correction came back on the next sync, and a fill whose
"Odometer not working" came back had its reading saved as 0 by the correction after. The screens lane
changed the edit to write what it takes away as a value: `full` and `noKm` false, `pump` and `place` '',
`lat` and `lng` null, and `odoBelowLast` null once a reading fits (diesel-calendar planner, 18 Dec).

What must hold:
  - each of those values, sent by a correction that is not stale, by every login that may correct a fill
    (the crew manager, the supervisor, the owner), is what the server stores, and what a phone pulls: none
    is put back from the stored copy. The same for AdBlue's `odoBelowLast`, and for a tick put back on.
  - a field the correcting phone never knew about -- written by another phone after it loaded the fill --
    is still carried over, and the correction's own change lands beside it.

Drives push() and pull() against a throwaway SQLite file.

    /usr/bin/python3 test_fill_clears.py
"""
import os
import sys
import tempfile

os.environ["DB_PATH"] = tempfile.mktemp(suffix=".db")
os.environ.pop("ENABLE_DEMO_SEED", None)
for _k in ("DATABASE_URL", "TURSO_URL", "TURSO_DATABASE_URL"):
    os.environ.pop(_k, None)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import sync_server as S  # noqa: E402

FAILS = []
OWNER = {"id": "u-own", "role": "owner"}
SUP = {"id": "u-sup", "role": "supervisor"}
CREWM = {"id": "u-cm", "role": "crewmanager"}
NOW = S.now_ms()
_t = [NOW - 3600000]


def check(label, cond, detail=""):
    print("  %s  %s" % ("ok " if cond else "FAIL", label))
    if not cond:
        if detail:
            print("        " + detail)
        FAILS.append(label)


def tick():
    _t[0] += 1000
    return _t[0]


def push(actor, store, data, upd=None):
    return S.push([{"store": store, "id": data["id"], "updatedAt": upd if upd is not None else tick(),
                    "data": dict(data)}], actor)


def stored(store, rid):
    c = S.db()
    try:
        row = c.execute("SELECT data FROM records WHERE store=? AND id=?", (store, rid)).fetchone()
    finally:
        c.close()
    return S.json.loads(row[0]) if row else None


def pulled(store, rid):
    """The copy a manager's phone is sent."""
    since, got = 0, None
    for _ in range(100):
        page = S.pull(since, actor=OWNER)
        for r in page["records"]:
            if r["store"] == store and r["id"] == rid:
                got = r["data"]
        since = page["maxRev"]
        if not page["more"]:
            return got
    raise RuntimeError("pull never reached the end")


# A part fill saved with no reading, at a pump, at a place read as a point, below the last reading.
FILL = {"busId": "b1", "litres": 120, "cost": 120 * 92, "odometer": 0, "full": False, "noKm": True,
        "pump": "HP Sitapura", "place": "26.91240, 75.78730", "lat": 26.9124, "lng": 75.7873,
        "odoBelowLast": 118000, "at": NOW - 7200000, "by": "u-sup"}
# What Next's fill edit writes for each thing a person takes away (busadmin.js doEditFill and applyFill).
CLEARED = {"full": True, "noKm": False, "pump": "", "place": "", "lat": None, "lng": None, "odoBelowLast": None}
TAKEN_OFF = {"full": False, "noKm": False, "pump": "", "place": "", "lat": None, "lng": None, "odoBelowLast": None}


def same(rec, want):
    return {k: (rec or {}).get(k, "MISSING") for k in want} == want


def main():
    S.bootstrap()

    print("A correction that is not stale, by each login that may correct a fill")
    for n, who in enumerate((CREWM, SUP, OWNER)):
        rid = "f-clear-%d" % n
        push(SUP, "fuel", dict(FILL, id=rid))
        fix = dict(FILL, id=rid, litres=130, odometer=118400, **CLEARED)
        res = push(who, "fuel", fix)
        check("%s: the correction lands" % who["role"], res["applied"] == 1 and not res["refused"], "%r" % res)
        check("%s: \"Filled to full\" ticked, \"Odometer not working\" unticked, Pump and Where emptied, the "
              "below-last mark gone: each is stored as sent" % who["role"], same(stored("fuel", rid), CLEARED),
              "stored %r" % {k: stored("fuel", rid).get(k, "MISSING") for k in CLEARED})
        check("%s:   ...and is what a phone pulls" % who["role"], same(pulled("fuel", rid), CLEARED),
              "pulled %r" % {k: (pulled("fuel", rid) or {}).get(k, "MISSING") for k in CLEARED})

    rid = "f-full-off"
    push(SUP, "fuel", dict(FILL, id=rid, full=True, noKm=False, odometer=118400))
    push(CREWM, "fuel", dict(FILL, id=rid, odometer=118400, **TAKEN_OFF))
    check("a full tank corrected to a part fill is stored as a part fill", same(stored("fuel", rid), TAKEN_OFF),
          "stored %r" % {k: stored("fuel", rid).get(k, "MISSING") for k in TAKEN_OFF})
    push(CREWM, "fuel", dict(FILL, id=rid, odometer=0, **dict(TAKEN_OFF, noKm=True)))
    check("a tick put back on is stored too", stored("fuel", rid).get("noKm") is True,
          "stored %r" % stored("fuel", rid).get("noKm"))

    rid = "d-below"
    push(SUP, "def", {"id": rid, "busId": "b1", "litres": 20, "cost": 1800, "odometer": 117500,
                      "odoBelowLast": 118000, "at": NOW - 7200000})
    push(CREWM, "def", {"id": rid, "busId": "b1", "litres": 20, "cost": 1800, "odometer": 118200,
                        "odoBelowLast": None, "at": NOW - 7200000})
    check("AdBlue: a reading corrected to fit loses its below-last mark",
          "odoBelowLast" in stored("def", rid) and stored("def", rid)["odoBelowLast"] is None,
          "stored %r" % stored("def", rid))

    print("\nA field the correcting phone never knew about is still kept")
    rid = "f-stale"
    t0 = tick()
    push(SUP, "fuel", dict(FILL, id=rid, pump="", place="", lat=None, lng=None), t0)
    held = stored("fuel", rid)                      # the crew manager's phone loads it here
    for k in ("pump", "place", "lat", "lng"):       # an older copy: from before those were written at all
        held.pop(k, None)
    push(SUP, "fuel", dict(FILL, id=rid), t0 + 5000)  # the supervisor's phone fills in the pump and the place
    res = push(CREWM, "fuel", dict(held, litres=125), t0 + 2000)   # the correction, stamped in between
    check("stamped before the supervisor's save, its person is told that somebody was first, and nothing changes",
          [r["reason"] for r in res["refused"]] == ["stale"] and stored("fuel", rid)["litres"] == 120, "%r" % res)
    res = push(CREWM, "fuel", dict(held, litres=125), t0 + 7000)   # and stamped after it
    rec = stored("fuel", rid)
    check("stamped after it, the correction lands", res["applied"] == 1 and not res["refused"], "%r" % res)
    check("  ...with its own change", rec.get("litres") == 125, "stored litres %r" % rec.get("litres"))
    check("  ...and the pump and place it never saw are kept",
          (rec.get("pump"), rec.get("place"), rec.get("lat"), rec.get("lng"))
          == ("HP Sitapura", "26.91240, 75.78730", 26.9124, 75.7873), "stored %r" % rec)

    print("\nRESULT: " + ("ALL PASS" if not FAILS else "%d FAILED -> %s" % (len(FAILS), FAILS)))
    return 1 if FAILS else 0


if __name__ == "__main__":
    sys.exit(main())
