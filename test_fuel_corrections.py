#!/usr/bin/env python3
"""A diesel or AdBlue fill put right after it was saved: what the server lets a correction change, and what a removal
means (docs/v2/plan/saathi-next-diesel-calendar-ux.md; contract 4.4 `fuel`).

  - Who logged a fill, and when, stay as they were whoever corrects it. A fill from before 7 Dec, which has no
    `loggedAt`, keeps the moment it was typed when its day is moved, once.
  - What a correction takes away (a tick, the pump, the place, a warning kept) stays away.
  - A removed fill stays removed until somebody who may remove one puts it back. A correction made meanwhile on
    another phone is refused, in words, whichever of the two reached that phone first. The same fill sent again, its
    answer lost, or removed on two phones, is no quarrel.
  - Only the owner, a supervisor and the crew manager do any of it.

Drives push() against a throwaway SQLite file.

    /usr/bin/python3 test_fuel_corrections.py
"""
import json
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
CM = {"id": "u-cm", "role": "crewmanager"}
STORE = {"id": "u-st", "role": "store"}
DRV = {"id": "u-drv", "role": "driver"}
MECH = {"id": "u-m1", "role": "mechanic"}
DAY = 86400000
GONE = "this fill was removed, so the change to it was not saved"


def check(label, cond, detail=""):
    print("  %s  %s" % ("ok " if cond else "FAIL", label))
    if not cond:
        if detail:
            print("        " + detail)
        FAILS.append(label)


_last = [0]


def stamp(above=0):
    _last[0] = max(_last[0] + 1, S.now_ms(), above + 1)
    return _last[0]


def push(actor, store, data, upd=None, **pair):
    r = {"store": store, "id": data["id"], "data": json.loads(json.dumps(data)), "updatedAt": upd or stamp()}
    r.update(pair)
    return S.push([r], actor)


def row(store, rid):
    c = S.db()
    try:
        got = c.execute("SELECT data, updatedAt FROM records WHERE store=? AND id=?", (store, rid)).fetchone()
    finally:
        c.close()
    return (json.loads(got[0]), got[1]) if got else (None, None)


def landed(r):
    return r["applied"] == 1 and not r["refused"]


def why(r):
    return [x["reason"] for x in r["refused"]]


T = S.now_ms() - 20 * DAY
_n = [0]


def logged(store="fuel", **kw):
    """A fill as the storekeeper logged it, with what `kw` changes. Returns (the stored copy, its stamp)."""
    _n[0] += 1
    d = {"id": "%s-%d" % (store, _n[0]), "busId": "b1", "at": T, "loggedAt": T + 3 * 3600000, "by": STORE["id"],
         "litres": 375, "cost": 35562, "odometer": 239965}
    if store == "fuel":
        d.update({"full": True, "pump": "IOCL Shahpura", "place": "Shahpura", "lat": 27.3, "lng": 75.9})
    d.update(kw)
    d = {k: v for k, v in d.items() if v is not ...}
    assert landed(push(STORE, store, d)), d
    return row(store, d["id"])


print("Who may put a fill right")
for store in ("fuel", "def"):
    for who, may in ((OWNER, True), (SUP, True), (CM, True), (STORE, False), (DRV, False), (MECH, False)):
        copy, base = logged(store)
        r = push(who, store, dict(copy, litres=357, at=T - DAY, busId="b2"), base=base, touched=["at", "busId", "litres"])
        got, _ = row(store, copy["id"])
        check("%s, %s: the litres, the day and the bus %s" % (store, who["role"], "change" if may else "do not change"),
              landed(r) == may and (got["litres"], got["at"], got["busId"]) == ((357, T - DAY, "b2") if may else (375, T, "b1")),
              "%s %s" % (r, got))

print("\nWho logged it, and when, stay as they were")
for who in (OWNER, SUP, CM):
    copy, base = logged()
    for pair in ({}, {"base": base, "touched": ["by", "litres", "loggedAt"]}):
        r = push(who, "fuel", dict(copy, litres=350 + len(pair), by=who["id"], loggedAt=T + 9 * DAY), **pair)
        got, _ = row("fuel", copy["id"])
        check("%s, %s: another name and another time are not taken, the litres are" % (who["role"], "saying what changed" if pair else "the whole copy, as the older apps send it"),
              landed(r) and got["by"] == STORE["id"] and got["loggedAt"] == copy["loggedAt"] and got["litres"] == 350 + len(pair),
              "%s %s" % (r, got))
copy, base = logged()
bare = {k: v for k, v in copy.items() if k not in ("by", "loggedAt")}
push(CM, "fuel", dict(bare, litres=351), base=base, touched=["by", "litres", "loggedAt"])
got, _ = row("fuel", copy["id"])
check("nor taken off by leaving them out", got.get("by") == STORE["id"] and got.get("loggedAt") == copy["loggedAt"], str(got))

copy, base = logged(loggedAt=...)
check("a fill from before 7 Dec has no time it was logged", "loggedAt" not in copy)
push(CM, "fuel", dict(copy, litres=360, loggedAt=T + 5 * DAY), base=base, touched=["litres", "loggedAt"])
got, base = row("fuel", copy["id"])
check("a correction of its litres gives it none", got["litres"] == 360 and got.get("loggedAt") is None, str(got))
push(CM, "fuel", dict(got, at=T - 2 * DAY), base=base, touched=["at"])
got, base = row("fuel", copy["id"])
check("moved to its right day, it keeps the moment it was typed", got["at"] == T - 2 * DAY and got.get("loggedAt") == T, str(got))
push(SUP, "fuel", dict(got, at=T - 4 * DAY), base=base, touched=["at"])
got, base = row("fuel", copy["id"])
check("and that moment still when it is moved again", got["at"] == T - 4 * DAY and got.get("loggedAt") == T, str(got))
copy, base = logged(by=...)
push(CM, "fuel", dict(copy, by=CM["id"], cost=1), base=base, touched=["by", "cost"])
got, _ = row("fuel", copy["id"])
check("a fill with no name on it is given none by its corrector", got["cost"] == 1 and got.get("by") is None and got["_createdBy"] == STORE["id"], str(got))

print("\nWhat a correction takes away stays away")
copy, base = logged(full=False, noKm=True, odoBelowLast=240100, odometer=0)
new = {"full": True, "noKm": False, "odometer": 239965, "odoBelowLast": None, "pump": "", "place": "", "lat": None, "lng": None}
for pair in ({"base": base, "touched": sorted(new)}, {}):
    r = push(CM, "fuel", dict(copy, **new), **pair)
    got, _ = row("fuel", copy["id"])
    check("the ticks, the pump, the place and the old warning%s" % (", from the whole copy" if not pair else ""),
          landed(r) and {k: got.get(k) for k in new} == new, "%s %s" % (r, got))

print("\nA removed fill stays removed")
for who in (OWNER, SUP, CM):
    copy, base = logged()
    r = push(who, "fuel", dict(copy, _deleted=True), base=base, touched=["_deleted"])
    check("%s removes one" % who["role"], landed(r) and row("fuel", copy["id"])[0].get("_deleted") is True, str(r))
copy, base = logged()
r = push(STORE, "fuel", dict(copy, _deleted=True), base=base, touched=["_deleted"])
check("the storekeeper does not", bool(why(r)) and not row("fuel", copy["id"])[0].get("_deleted"), str(r))


def removed(store="fuel", **kw):
    copy, base = logged(store, **kw)
    assert landed(push(SUP, store, dict(copy, _deleted=True), base=base, touched=["_deleted"]))
    return copy, base


for store in ("fuel", "def"):
    for who in (OWNER, SUP, CM, STORE):
        for later in (True, False):
            copy, base = logged(store)
            made = None if later else stamp()
            assert landed(push(SUP if who is not SUP else CM, store, dict(copy, _deleted=True), base=base, touched=["_deleted"]))
            before = row(store, copy["id"])
            r = push(who, store, dict(copy, litres=300), made, base=base, touched=["litres"])
            check("%s, %s, not knowing: a correction made %s is refused, in words" % (store, who["role"], "after" if later else "before"),
                  why(r) == [GONE] and row(store, copy["id"]) == before, "%s %s" % (r, row(store, copy["id"])))
copy, base = removed()
before = row("fuel", copy["id"])
r = push(CM, "fuel", dict(copy, litres=300))
check("sent whole, as the older apps do, too", why(r) == [GONE] and row("fuel", copy["id"]) == before, str(r))
gone, at = row("fuel", copy["id"])
r = push(CM, "fuel", dict(gone, litres=300), base=at, touched=["litres"])
check("the removal pulled first, and the correction put back on top of it: refused as well, the removed fill as it was",
      why(r) == [GONE] and row("fuel", copy["id"]) == before, "%s %s" % (r, row("fuel", copy["id"])))

copy, base = logged()
push(CM, "fuel", dict(copy, _deleted=True), base=base, touched=["_deleted"])
before = row("fuel", copy["id"])
r = push(SUP, "fuel", dict(copy, litres=300, _deleted=True), base=base, touched=["_deleted", "litres"])
check("removed on two phones: both are told it is done, and it stands as the first left it",
      landed(r) and row("fuel", copy["id"])[0]["litres"] == 375 and row("fuel", copy["id"])[0]["_by"] == CM["id"], "%s %s" % (r, row("fuel", copy["id"])))
for early in (True, False):
    _n[0] += 1
    first = {"id": "fuel-%d" % _n[0], "busId": "b1", "at": T, "loggedAt": T, "by": STORE["id"], "litres": 50, "cost": 1, "odometer": 5}
    sent = stamp()
    assert landed(push(STORE, "fuel", first, sent, base=0, touched=sorted(first)))
    copy, base = row("fuel", first["id"])
    assert landed(push(CM, "fuel", dict(copy, _deleted=True), stamp(base), base=base, touched=["_deleted"]))
    was, was_at = row("fuel", first["id"])
    r = push(STORE, "fuel", first, sent if early else was_at + 50, **({"base": 0, "touched": []} if early else {}))
    now, now_at = row("fuel", first["id"])
    check("logged, the answer lost, removed as a copy, sent again%s: landed, and still removed" % ("" if early else " under a later stamp"),
          landed(r) and now.get("_deleted") is True and now["_by"] == CM["id"], "%s %s" % (r, now))
    check("  ...%s" % ("the record as it was" if early else "stamped later than that phone's own, so that the removal reaches it"),
          now_at == was_at if early else now_at > was_at + 50 and now["updatedAt"] == now_at, "%s, was %s" % (now_at, was_at))

print("\nPut back")
for who, may in ((OWNER, True), (SUP, True), (CM, True), (STORE, False)):
    copy, _ = removed()
    gone, at = row("fuel", copy["id"])
    r = push(who, "fuel", dict(gone, _deleted=False), base=at, touched=["_deleted"])
    got, _ = row("fuel", copy["id"])
    check("by %s: %s" % (who["role"], "it is as it was" if may else "refused"),
          landed(r) == may and bool(got.get("_deleted")) != may and got["litres"] == 375 and got["by"] == STORE["id"], "%s %s" % (r, got))
copy, _ = removed()
gone, at = row("fuel", copy["id"])
push(CM, "fuel", dict(gone, _deleted=False), base=at, touched=["_deleted"])
back, at = row("fuel", copy["id"])
push(SUP, "fuel", dict(back, _deleted=True), base=at, touched=["_deleted"])
before = row("fuel", copy["id"])
r = push(CM, "fuel", dict(back, litres=300), base=at, touched=["litres"])
check("put back once and removed again: a correction of the copy in between does not bring it back",
      back.get("_deleted") is False and why(r) == [GONE] and row("fuel", copy["id"]) == before, "%s %s" % (r, row("fuel", copy["id"])))

# An older page puts the whole of its copy, the false that a fill put back carries ever after with it, and it has no way to put one back.
r = push(CM, "fuel", dict(back, litres=310))
twice = copy["id"]
check("nor does one that an older app sends whole", why(r) == [GONE] and row("fuel", copy["id"]) == before, "%s %s" % (r, row("fuel", copy["id"])))

print("\nSent again, its answer lost")
P1, P2 = "pageofcm", "pageofsup"
assert S._is_sending([P1, 1]) and S._is_sending([P2, 1])
for store in ("fuel", "def"):
    copy, base = logged(store)
    take = {"base": base, "touched": ["_deleted"], "sending": {"id": [P1, 1]}}
    at1 = stamp()
    assert landed(push(CM, store, dict(copy, _deleted=True), at1, **take))
    gone, at = row(store, copy["id"])
    assert landed(push(SUP, store, dict(gone, _deleted=False), base=at, touched=["_deleted"], sending={"id": [P2, 1]}))
    before = row(store, copy["id"])
    r = push(CM, store, dict(copy, _deleted=True), at1, **take)
    check("%s: a removal, after somebody put the fill back: landed, and the fill stays" % store, landed(r) and row(store, copy["id"]) == before, "%s %s" % (r, row(store, copy["id"])))
    r = push(CM, store, dict(copy, _deleted=True), stamp(before[1]), **take)
    now, now_at = row(store, copy["id"])
    check("  ...under a later stamp: stamped above it, so that the fill comes back on that phone too",
          landed(r) and not now.get("_deleted") and now_at > before[1] and now["_by"] == SUP["id"], "%s %s" % (r, now))
    r = push(CM, store, dict(now, _deleted=True), now_at - 90000, base=now_at, touched=["_deleted"], sending={"id": [P1, 2]})
    check("  ...and removed anew by somebody who has seen it put back: gone, also from a phone whose clock is slow",
          landed(r) and row(store, copy["id"])[0].get("_deleted") is True and row(store, copy["id"])[1] > now_at, str(r))

    copy, base = logged(store)
    assert landed(push(SUP, store, dict(copy, _deleted=True), base=base, touched=["_deleted"], sending={"id": [P2, 1]}))
    gone, at = row(store, copy["id"])
    give, at1 = {"base": at, "touched": ["_deleted"], "sending": {"id": [P1, 1]}}, stamp()
    assert landed(push(CM, store, dict(gone, _deleted=False), at1, **give))
    back, at = row(store, copy["id"])
    assert landed(push(SUP, store, dict(back, _deleted=True), base=at, touched=["_deleted"], sending={"id": [P2, 2]}))
    before = row(store, copy["id"])
    r = push(CM, store, dict(gone, _deleted=False), at1, **give)
    check("%s: a putting back, after somebody removed the fill again: landed, and it stays removed" % store, landed(r) and row(store, copy["id"]) == before, "%s %s" % (r, row(store, copy["id"])))

    copy, base = logged(store)
    assert landed(push(SUP, store, dict(copy, _deleted=True), base=base, touched=["_deleted"], sending={"id": [P2, 1]}))
    take, at1 = {"base": base, "touched": ["_deleted"], "sending": {"id": [P1, 1]}}, stamp()
    assert landed(push(CM, store, dict(copy, _deleted=True), at1, **take))
    gone, at = row(store, copy["id"])
    assert landed(push(SUP, store, dict(gone, _deleted=False), base=at, touched=["_deleted"], sending={"id": [P2, 2]}))
    before = row(store, copy["id"])
    r = push(CM, store, dict(copy, _deleted=True), at1, **take)
    check("%s: a removal of a fill that was removed already, sent again after it was put back: the fill stays" % store,
          landed(r) and row(store, copy["id"]) == before, "%s %s" % (r, row(store, copy["id"])))

print("\nRemoved, or put back, from a copy of before somebody's correction")
for store in ("fuel", "def"):
    for how, pair in (("this app", {"touched": ["_deleted"]}), ("an older app, the whole copy", {})):
        copy, base = logged(store)
        assert landed(push(CM, store, dict(copy, litres=357, at=T - DAY), base=base, touched=["at", "litres"]))
        r = push(SUP, store, dict(copy, _deleted=True), **(dict(pair, base=base) if pair else {}))
        gone, at = row(store, copy["id"])
        check("%s, %s: the correction is still on what was removed" % (store, how),
              landed(r) and gone.get("_deleted") is True and (gone["litres"], gone["at"]) == (357, T - DAY), "%s %s" % (r, gone))
        r = push(CM, store, dict(copy, _deleted=False), base=base, touched=["_deleted"])
        back, _ = row(store, copy["id"])
        check("  ...and on what is put back, from the older copy as well", landed(r) and not back.get("_deleted") and (back["litres"], back["at"]) == (357, T - DAY), "%s %s" % (r, back))
        said = [(x["action"], x["by"], x["fields"].get("litres")) for x in S.read_changelog(store=store, rid=copy["id"])["rows"]]
        check("  ...and in the log nobody but its corrector has changed the litres",
              said == [("restore", CM["id"], [None, 357]), ("delete", SUP["id"], [357, None]), ("edit", CM["id"], [375, 357]), ("add", STORE["id"], [None, 375])], str(said))

print("\nAn older app, which sends the whole of its copy, has not heard that the fill was moved")
for store in ("fuel", "def"):
    for later in (False, True):
        copy, base = logged(store)
        made = None if later else stamp()
        assert landed(push(CM, store, dict(copy, at=T - 4 * DAY, busId="b2", odometer=120000), base=base, touched=["at", "busId", "odometer"]))
        before = row(store, copy["id"])
        r = push(SUP, store, dict(copy, litres=340), made)
        check("%s: its correction of the litres, made %s the move, is told that somebody was first; the fill stays where it was moved" % (store, "after" if later else "before"),
              why(r) == ["stale"] and row(store, copy["id"]) == before, "%s %s" % (r, row(store, copy["id"])))
        r = push(SUP, store, dict(copy, _deleted=True), made)
        gone, _ = row(store, copy["id"])
        check("  ...its removal %s" % ("too" if not later else "lands, and says nothing about the day or the bus"),
              (why(r) == ["stale"] and (gone, _) == before) if not later else landed(r) and gone.get("_deleted") is True and (gone["at"], gone["busId"], gone["odometer"]) == (T - 4 * DAY, "b2", 120000),
              "%s %s" % (r, gone))
    copy, base = logged(store)
    assert landed(push(CM, store, dict(copy, at=T - 4 * DAY, busId="b2"), base=base, touched=["at", "busId"]))
    moved, _ = row(store, copy["id"])
    r = push(SUP, store, dict(moved, litres=340))
    got, _ = row(store, copy["id"])
    check("%s: once it has heard, its correction lands" % store, landed(r) and (got["litres"], got["at"], got["busId"]) == (340, T - 4 * DAY, "b2"), "%s %s" % (r, got))
    r = push(STORE, store, dict(copy, litres=340))
    check("%s: the storekeeper is told what the rule is, not that somebody was first" % store, why(r) and why(r) != ["stale"], str(r))

print("\nThe log has it")
lines = S.read_changelog(store="fuel", rid=twice)["rows"]
check("added, removed, put back, removed: four lines, and the refused correction none",
      [x["action"] for x in lines] == ["delete", "restore", "delete", "add"], str([x["action"] for x in lines]))

print("\nRESULT: %s" % ("ALL PASS" if not FAILS else "%d FAILED" % len(FAILS)))
sys.exit(1 if FAILS else 0)
