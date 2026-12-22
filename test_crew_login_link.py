#!/usr/bin/env python3
"""Only an owner or a supervisor links a crew record to a login, and only a crew login is ever switched off.

The server-bugs report of 17 Dec, S1. A crew record (`drivers`) whose `userId` names a login and whose status
is left or archived switches that login off: push() calls _sync_disabled_login, and rebuild_disabled_logins
does it again at every cold start. Nothing checked what the record named. A crew manager -- or a supervisor
-- pushed one record, {"name": "Temp helper", "userId": <the owner's login>, "status": "left"}, the owner's
open session was refused at once, a fresh sign-in was refused, and a restart kept it that way.

What must hold:
  - setting or changing `userId` on a crew record needs an owner or a supervisor, and then only to a
    driver's or a conductor's login (or one waiting for its PIN, which register-roster only ever makes
    for crew). The crew manager's record naming the owner is refused, and the owner still signs in,
    before and after a cold start.
  - a crew manager's own work goes on: an edit that keeps the link, marking a linked driver left (which
    switches the driver off) and bringing them back (which switches them on). A copy loaded before the
    record was linked, sent back with no login, keeps the link rather than losing the work.
  - _sync_disabled_login and rebuild_disabled_logins switch off only driver and conductor logins: a
    record already stored naming a manager's login (as the bug left them) switches nobody else off.
  - keeping the link is never what lets an older write in (review of 18 Dec, F2). Kept by the guard, it
    changed the payload, and push() stamps a payload its guards changed above the stored row and applies
    it: the crew manager's copy from before the link, edited offline and pushed after the supervisor
    linked the login and moved the driver, put the old bus and seat back, and a driver marked left since
    came back on with their login. A write without base and touched stamped older than the stored record
    is refused "stale", as on bc79b27. One that wins is still stamped above, so the crew manager's phone
    pulls the link back, and the same push sent again after its answer was lost is taken as a replay.
  - a departure stands against a copy from before it (review of 18 Dec, R2-1). The checks above mark the
    driver left by the status alone; every client also writes the day, the reason and the rehire answer
    and empties the seat. The merge carried those into the crew manager's older copy, which made it a
    correction, stamped above the departure and applied: the driver came back on, login and all, on
    bc79b27 too. With base and touched the status, no R field, stood as the old copy had it. Now an edit
    on an old copy keeps the departure as stored and its own changes land; one without the pair stamped
    older is refused "stale". Bringing somebody back (a new rejoinedAt, which every way back stamps), a
    change on the latest copy and one stamped after the departure are their sender's, as before.

Drives push() against a throwaway SQLite file. Every login is made here with a random PIN that is never
printed.

    /usr/bin/python3 test_crew_login_link.py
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
PINS = {}


def check(label, cond, detail=""):
    print("  %s  %s" % ("ok " if cond else "FAIL", label))
    if not cond:
        if detail:
            print("        " + detail)
        FAILS.append(label)


def login(name, role):
    pin = S.random_pin()
    u = S.create_user(name, role, pin)
    PINS[u["id"]] = pin
    return dict(u)


def token(u):
    r = S.do_login(u["id"], PINS[u["id"]])
    return r and r["token"]


def push(actor, store, rid, data, upd=None):
    """One record, as a phone sends it, stamped now unless `upd` says when the phone saved it."""
    time.sleep(0.002)
    return S.push([{"store": store, "id": rid, "updatedAt": upd or S.now_ms(),
                    "data": dict(S.json.loads(S.json.dumps(data)), id=rid)}], actor)


def changed(copy, sent):
    """`touched` as the phone works it out: every top-level field where what it sends differs from its copy."""
    gone = object()
    return sorted(k for k in set(copy) | set(sent) if k not in S._META and copy.get(k, gone) != sent.get(k, gone))


def stamped(store, rid):
    """The stamp the server keeps the row under."""
    c = S.db()
    try:
        return c.execute("SELECT updatedAt FROM records WHERE store=? AND id=?", (store, rid)).fetchone()[0]
    finally:
        c.close()


def stored(store, rid):
    c = S.db()
    try:
        row = c.execute("SELECT data FROM records WHERE store=? AND id=?", (store, rid)).fetchone()
    finally:
        c.close()
    return S.json.loads(row[0]) if row else None


def legacy(rid, data):
    """A crew record written straight into the table, as the bug left them: no guard ever saw it."""
    with S._lock:
        c = S.db()
        rev = S._base_rev(c)
        S._upsert_record(c, "drivers", rid, dict(data, id=rid), S.now_ms(), rev)
        c.commit()
        c.close()


def reasons(res):
    return [r.get("reason") for r in res.get("refused") or []]


def main():
    S.bootstrap()
    owner, sup, cm = login("Owner", "owner"), login("Sup", "supervisor"), login("Crew Mgr", "crewmanager")
    store = login("Store", "store")
    drv1, drv2, cond = login("D One", "driver"), login("D Two", "driver"), login("C One", "conductor")
    own_tok = token(owner)

    print("A crew manager names the owner's login on a crew record marked left (the report's push)")
    res = push(cm, "drivers", "crew-x", {"name": "Temp helper", "userId": owner["id"], "status": "left"})
    check("it is refused, and says who may link a crew record to a login",
          res["applied"] == 0 and any("owner or a supervisor" in (x or "") for x in reasons(res)), "%r" % res)
    check("the owner's open session still works", S.user_for_token(own_tok) is not None)
    check("the owner's login is not switched off", not S.login_disabled(owner["id"]))
    check("the owner signs in again", token(owner) is not None and not S.login_disabled(owner["id"]))
    S.rebuild_disabled_logins()
    check("and after a cold start the owner is still on", not S.login_disabled(owner["id"]))

    print("\nA supervisor or the owner may link a crew record, but only to a driver's or a conductor's login")
    for who, target in ((sup, owner), (sup, store), (owner, sup), (owner, cm)):
        res = push(who, "drivers", "crew-y", {"name": "Helper", "userId": target["id"], "status": "left"})
        check("%s naming the %s's login is refused" % (who["role"], target["role"]),
              res["applied"] == 0 and any("driver" in (x or "") and "conductor" in (x or "") for x in reasons(res)),
              "%r" % res)
        check("  ...and the %s's login is not switched off" % target["role"], not S.login_disabled(target["id"]))
    res = push(sup, "drivers", "crew-d1", {"name": "D One", "userId": drv1["id"], "status": "active", "busId": "b1"})
    check("a supervisor links a crew record to a driver's login", res["applied"] == 1, "%r" % res)
    res = push(owner, "drivers", "crew-c1", {"name": "C One", "userId": cond["id"], "status": "active"})
    check("the owner links one to a conductor's login", res["applied"] == 1, "%r" % res)
    res = S.push([{"store": "users", "id": "u-crew-new", "updatedAt": S.now_ms(),
                   "data": {"id": "u-crew-new", "name": "New Driver", "role": "driver"}},
                  {"store": "drivers", "id": "crew-new", "updatedAt": S.now_ms(),
                   "data": {"id": "crew-new", "name": "New Driver", "userId": "u-crew-new", "status": "active"}}],
                 sup)
    check("a supervisor links one to a crew login still waiting for its PIN, sent with its roster row "
          "(Next's logins sheet)", res["applied"] == 2, "%r" % res)
    with S._lock:
        c = S.db()
        S._upsert_record(c, "users", "u-office-new", {"id": "u-office-new", "name": "Office", "role": "office"},
                         S.now_ms(), S._base_rev(c))
        c.commit()
        c.close()
    res = push(sup, "drivers", "crew-y", {"name": "Helper", "userId": "u-office-new", "status": "active"})
    check("but not to one waiting for its PIN whose roster row is not crew",
          res["applied"] == 0 and any("driver" in (x or "") for x in reasons(res)), "%r" % res)

    print("\nThe crew manager's own work on crew records goes on")
    res = push(cm, "drivers", "crew-d1", {"name": "D One", "userId": drv1["id"], "status": "active", "busId": "b2"})
    check("an edit that keeps the link is taken", res["applied"] == 1, "%r" % res)
    res = push(cm, "drivers", "crew-d1", {"name": "D One", "userId": drv1["id"], "status": "left", "busId": "b2"})
    check("marking a linked driver left is taken", res["applied"] == 1, "%r" % res)
    check("  ...and switches that driver's login off", S.login_disabled(drv1["id"]))
    res = push(cm, "drivers", "crew-d1", {"name": "D One", "userId": drv1["id"], "status": "active", "busId": "b2"})
    check("bringing them back is taken, and switches the login on",
          res["applied"] == 1 and not S.login_disabled(drv1["id"]), "%r" % res)
    res = push(cm, "drivers", "crew-d1", {"name": "D One", "userId": None, "status": "active", "busId": "b3"})
    check("a copy loaded before the link was made, sent back with no login, is taken",
          res["applied"] == 1, "%r" % res)
    check("  ...and keeps the link it never knew about", (stored("drivers", "crew-d1") or {}).get("userId") == drv1["id"],
          "stored %r" % stored("drivers", "crew-d1"))
    check("  ...and its own change", (stored("drivers", "crew-d1") or {}).get("busId") == "b3")
    res = push(cm, "drivers", "crew-d1", {"name": "D One", "userId": drv2["id"], "status": "active", "busId": "b3"})
    check("moving the link to another driver's login is refused for the crew manager",
          res["applied"] == 0 and any("owner or a supervisor" in (x or "") for x in reasons(res)), "%r" % res)
    res = push(cm, "drivers", "crew-z", {"name": "Someone", "userId": drv2["id"], "status": "active"})
    check("so is a new crew record that names a login", res["applied"] == 0, "%r" % res)
    res = push(sup, "drivers", "crew-c1", {"name": "C One", "userId": None, "status": "active"})
    check("a supervisor may take a link off", res["applied"] == 1 and stored("drivers", "crew-c1").get("userId") is None,
          "%r" % res)

    print("\nA record already stored naming a manager's login switches nobody but crew off")
    legacy("crew-old", {"name": "Old helper", "userId": sup["id"], "status": "active"})
    res = push(cm, "drivers", "crew-old", {"name": "Old helper", "userId": sup["id"], "status": "left"})
    check("the crew manager marks it left (the link is not changed, so the edit is taken)", res["applied"] == 1,
          "%r" % res)
    check("  ...and the supervisor's login stays on", not S.login_disabled(sup["id"]))
    legacy("crew-old2", {"name": "Old helper 2", "userId": store["id"], "status": "left"})
    legacy("crew-old3", {"name": "Old helper 3", "userId": owner["id"], "status": "archived"})
    legacy("crew-c9", {"name": "C Nine", "userId": cond["id"], "status": "left"})
    S.rebuild_disabled_logins()
    check("a cold start does not switch the storekeeper or the owner off",
          not S.login_disabled(store["id"]) and not S.login_disabled(owner["id"]))
    check("  ...nor the supervisor", not S.login_disabled(sup["id"]))
    check("  ...and still switches off a conductor whose only crew record is left", S.login_disabled(cond["id"]))

    print("\nKeeping the link never lets an older write in (review of 18 Dec, F2; v1 and phones without the pair)")
    drv3, drv4, drv5 = login("D Three", "driver"), login("D Four", "driver"), login("D Five", "driver")
    crew = {"name": "D Three", "phone": "9000000001", "busId": "b1", "driverSlot": 1, "userId": None,
            "status": "active"}
    push(sup, "drivers", "crew-s", crew)
    copy = stored("drivers", "crew-s")            # the crew manager's phone has it, before the link
    edited = S.now_ms()                           # and puts the phone number right, offline
    push(sup, "drivers", "crew-s", dict(stored("drivers", "crew-s"), userId=drv3["id"], busId="b2", driverSlot=2))
    res = push(cm, "drivers", "crew-s", dict(copy, phone="9000000002"), edited)
    got = stored("drivers", "crew-s")
    check("the crew manager's copy from before the link, pushed after the supervisor's move, stamped older: "
          "refused stale", reasons(res) == ["stale"] and res["applied"] == 0, "%r" % res)
    check("  ...and the record keeps the link, the bus and the seat",
          got.get("userId") == drv3["id"] and got.get("busId") == "b2" and got.get("driverSlot") == 2
          and got.get("phone") == "9000000001", "stored %r" % got)
    push(sup, "drivers", "crew-l", dict(crew, name="D Four"))
    copy = stored("drivers", "crew-l")
    edited = S.now_ms()
    push(sup, "drivers", "crew-l", dict(stored("drivers", "crew-l"), userId=drv4["id"]))
    push(sup, "drivers", "crew-l", dict(stored("drivers", "crew-l"), status="left"))
    check("the supervisor links a driver's login and marks them left: the login is off",
          S.login_disabled(drv4["id"]))
    res = push(cm, "drivers", "crew-l", dict(copy, phone="9000000003"), edited)
    check("the crew manager's older copy, still active, pushed after: refused stale",
          reasons(res) == ["stale"] and res["applied"] == 0, "%r" % res)
    check("  ...the driver is still left, and their login still off",
          stored("drivers", "crew-l").get("status") == "left" and S.login_disabled(drv4["id"]),
          "stored %r" % stored("drivers", "crew-l"))
    push(sup, "drivers", "crew-w", dict(crew, name="D Five", userId=drv5["id"]))
    copy = dict(stored("drivers", "crew-w"), userId=None, phone="9000000004")
    time.sleep(0.005)
    at = S.now_ms()
    res = push(cm, "drivers", "crew-w", copy, at)
    kept = stored("drivers", "crew-w")
    check("a copy from before the link that wins on its own stamp lands, and keeps the link",
          res["applied"] == 1 and kept.get("userId") == drv5["id"] and kept.get("phone") == "9000000004",
          "%r, stored %r" % (res, kept))
    check("  ...stamped after the phone's own edit, so the phone takes the copy with the link",
          stamped("drivers", "crew-w") > at and kept.get("updatedAt") > at, "stored %r, sent %s" % (kept, at))
    again = push(cm, "drivers", "crew-w", copy, at)
    check("the same push sent again after its answer was lost: applied, nothing refused",
          again["applied"] == 1 and not again["refused"], "%r" % again)
    check("  ...taken as the replay it is: the record is as the first one left it, not written again",
          stored("drivers", "crew-w") == kept, "%r, then %r" % (kept, stored("drivers", "crew-w")))

    print("\nA departure stands against a copy from before it (review of 18 Dec, R2-1)")
    # Next's leave (crew.js leftPatch), as v2's and v1's: the reason, the day and the rehire answer are written
    # beside the status, and the seat is emptied. A crew manager's copy from before it has none of them.
    def leave(rec):
        return dict(rec, status="left", leftAt=S.now_ms(), leftReasonKey="resigned", leftNote="",
                    leftReason="Resigned", rehire="maybe", busId=None, driverSlot=None)

    def linked(name, rid):
        drv = login(name, "driver")
        push(sup, "drivers", rid, dict(crew, name=name, userId=drv["id"]))
        return drv, stored("drivers", rid), stamped("drivers", rid)

    drv, copy, base = linked("D Six", "crew-n1")      # the crew manager's phone has this copy
    edited = S.now_ms()                               # and puts the phone number right, offline
    push(sup, "drivers", "crew-n1", leave(stored("drivers", "crew-n1")))
    check("the supervisor marks the driver left, as Next does: the login is off", S.login_disabled(drv["id"]))
    res = push(cm, "drivers", "crew-n1", dict(copy, phone="9000000005"), edited)
    got = stored("drivers", "crew-n1")
    check("the crew manager's copy from before it, stamped older, without base and touched: refused stale",
          reasons(res) == ["stale"] and res["applied"] == 0, "%r" % res)
    check("  ...still left, with no seat, the reason kept, and the login still off",
          got.get("status") == "left" and got.get("busId") is None and got.get("driverSlot") is None
          and got.get("leftReasonKey") == "resigned" and got.get("phone") == "9000000001"
          and S.login_disabled(drv["id"]), "stored %r" % got)
    drv, copy, base = linked("D Seven", "crew-n2")
    edited = S.now_ms()
    with_doc = dict(stored("drivers", "crew-n2"), docs={"license": {"number": "RJ-77", "at": S.now_ms()}})
    push(sup, "drivers", "crew-n2", with_doc)          # a paper added before the leave: the copy lacks that too
    push(sup, "drivers", "crew-n2", leave(stored("drivers", "crew-n2")))
    res = push(cm, "drivers", "crew-n2", dict(copy, phone="9000000006"), edited)
    got = stored("drivers", "crew-n2")
    check("the same when the record gained something else as well, which the merge would add: refused stale",
          reasons(res) == ["stale"] and res["applied"] == 0, "%r" % res)
    check("  ...still left, with no seat, and the login still off",
          got.get("status") == "left" and got.get("busId") is None and S.login_disabled(drv["id"]), "stored %r" % got)
    drv, copy, base = linked("D Eight", "crew-n3")
    push(sup, "drivers", "crew-n3", leave(stored("drivers", "crew-n3")))
    gone = stored("drivers", "crew-n3")
    res = S.push([{"store": "drivers", "id": "crew-n3", "updatedAt": S.now_ms(), "base": base,
                   "touched": ["phone"],
                   "data": dict(copy, phone="9000000007")}], cm)
    got = stored("drivers", "crew-n3")
    check("with base and touched (an edit made on an old copy): the phone number lands",
          res["applied"] == 1 and not res["refused"] and got.get("phone") == "9000000007", "%r, stored %r" % (res, got))
    check("  ...and the departure stands: left, on the day and for the reason given, with no seat",
          all(got.get(k) == gone.get(k) for k in ("status", "leftAt", "leftReasonKey", "leftNote", "leftReason",
                                                  "rehire"))
          and got.get("busId") is None and got.get("driverSlot") is None, "left %r, stored %r" % (gone, got))
    check("  ...and the login is still off", S.login_disabled(drv["id"]))
    again = S.push([{"store": "drivers", "id": "crew-n3", "updatedAt": S.now_ms(), "base": base,
                     "touched": ["phone"],
                     "data": dict(copy, phone="9000000007")}], cm)
    got = stored("drivers", "crew-n3")
    check("  ...and the same push sent again after its answer was lost: applied, nothing refused, still left",
          again["applied"] == 1 and not again["refused"] and got.get("status") == "left"
          and got.get("phone") == "9000000007" and S.login_disabled(drv["id"]), "%r, stored %r" % (again, got))
    # Somebody who left once and came back: Next's "Bring back" (crew.js backPatch) writes the departure's fields
    # empty, so a copy from between has them, empty, and the merge carries nothing in. They go back as stored.
    drv, _, _ = linked("D Twelve", "crew-n7")
    push(sup, "drivers", "crew-n7", leave(stored("drivers", "crew-n7")))
    push(sup, "drivers", "crew-n7", dict(stored("drivers", "crew-n7"), status="active", leftAt=None, leftReason="",
                                         leftReasonKey=None, leftNote="", rehire=None, archivedAt=None,
                                         rejoinedAt=S.now_ms()))
    copy, base = stored("drivers", "crew-n7"), stamped("drivers", "crew-n7")
    push(sup, "drivers", "crew-n7", dict(leave(stored("drivers", "crew-n7")), leftReasonKey="absconded",
                                         leftReason="Absconded", rehire="no"))
    gone = stored("drivers", "crew-n7")
    res = S.push([{"store": "drivers", "id": "crew-n7", "updatedAt": S.now_ms(), "base": base,
                   "touched": ["phone"],
                   "data": dict(copy, phone="9000000009")}], cm)
    got = stored("drivers", "crew-n7")
    check("left a second time, on a copy from after the first return: the departure stands as written",
          res["applied"] == 1 and got.get("phone") == "9000000009"
          and all(got.get(k) == gone.get(k) for k in ("status", "leftAt", "leftReasonKey", "leftNote", "leftReason",
                                                      "rehire"))
          and S.login_disabled(drv["id"]), "%r, left %r, stored %r" % (res, gone, got))
    push(sup, "drivers", "crew-n7", dict(stored("drivers", "crew-n7"), status="active", leftAt=None, leftReason="",
                                         leftReasonKey=None, leftNote="", rehire=None, archivedAt=None,
                                         rejoinedAt=S.now_ms()))
    copy, base = stored("drivers", "crew-n7"), stamped("drivers", "crew-n7")
    push(sup, "drivers", "crew-n7", dict(stored("drivers", "crew-n7"), status="archived", archivedAt=S.now_ms()))
    gone = stored("drivers", "crew-n7")
    res = S.push([{"store": "drivers", "id": "crew-n7", "updatedAt": S.now_ms(), "base": base,
                   "touched": ["phone"],
                   "data": dict(copy, phone="9000000010")}], cm)
    got = stored("drivers", "crew-n7")
    check("  ...and archived after coming back: archived still, on the day it was archived",
          res["applied"] == 1 and got.get("phone") == "9000000010" and got.get("status") == "archived"
          and got.get("archivedAt") == gone.get("archivedAt") and S.login_disabled(drv["id"]),
          "%r, archived %r, stored %r" % (res, gone, got))
    drv, copy, base = linked("D Nine", "crew-n4")
    push(sup, "drivers", "crew-n4", dict(stored("drivers", "crew-n4"), status="archived", archivedAt=S.now_ms()))
    gone = stored("drivers", "crew-n4")
    res = S.push([{"store": "drivers", "id": "crew-n4", "updatedAt": S.now_ms(), "base": base,
                   "touched": ["phone"],
                   "data": dict(copy, phone="9000000008")}], cm)
    got = stored("drivers", "crew-n4")
    check("archived the same way: the edit on the old copy lands, archived still, the login off",
          res["applied"] == 1 and got.get("phone") == "9000000008" and got.get("status") == "archived"
          and got.get("archivedAt") == gone.get("archivedAt") and S.login_disabled(drv["id"]),
          "%r, stored %r" % (res, got))
    # A copy whose own status changed as well (its sender saw them on leave, say), so that touched names it: the
    # departure still stands, because nothing in the write brings them back (third revision, 19 Dec).
    drv, copy, base = linked("D Fourteen", "crew-n9")
    push(sup, "drivers", "crew-n9", leave(stored("drivers", "crew-n9")))
    gone = stored("drivers", "crew-n9")
    res = S.push([{"store": "drivers", "id": "crew-n9", "updatedAt": S.now_ms(), "base": base,
                   "touched": ["phone", "status"], "data": dict(copy, phone="9000000013", status="active")}], cm)
    got = stored("drivers", "crew-n9")
    check("the same with the status named in touched: the phone number lands, and the departure still stands",
          res["applied"] == 1 and got.get("phone") == "9000000013"
          and all(got.get(k) == gone.get(k) for k in ("status", "leftAt", "leftReasonKey", "leftNote", "leftReason",
                                                      "rehire"))
          and S.login_disabled(drv["id"]), "%r, left %r, stored %r" % (res, gone, got))
    drv, _, _ = linked("D Ten", "crew-n5")
    push(sup, "drivers", "crew-n5", leave(stored("drivers", "crew-n5")))
    left, at_left = stored("drivers", "crew-n5"), stamped("drivers", "crew-n5")
    push(sup, "drivers", "crew-n5", dict(left, leftNote="settled his advance"))   # the copy is old now
    back = dict(left, status="active", leftAt=None, leftReason="", leftReasonKey=None, leftNote="", rehire=None,
                rejoinedAt=S.now_ms())                                            # Next's "Bring back"
    res = S.push([{"store": "drivers", "id": "crew-n5", "updatedAt": S.now_ms(), "base": at_left,
                   "touched": changed(left, back), "data": back}], cm)
    got = stored("drivers", "crew-n5")
    check("bringing somebody back on an old copy of their departed record still brings them back",
          res["applied"] == 1 and got.get("status") == "active" and not S.login_disabled(drv["id"]),
          "%r, stored %r" % (res, got))
    drv, _, _ = linked("D Eleven", "crew-n6")
    push(sup, "drivers", "crew-n6", leave(stored("drivers", "crew-n6")))
    latest, at = stored("drivers", "crew-n6"), stamped("drivers", "crew-n6")
    res = S.push([{"store": "drivers", "id": "crew-n6", "updatedAt": S.now_ms(), "base": at, "touched": ["status"],
                   "data": dict(latest, status="active")}], sup)
    check("and a change made on the latest copy is its sender's to make, as before",
          res["applied"] == 1 and stored("drivers", "crew-n6").get("status") == "active"
          and not S.login_disabled(drv["id"]), "%r" % res)
    drv, _, _ = linked("D Thirteen", "crew-n8")
    push(sup, "drivers", "crew-n8", leave(stored("drivers", "crew-n8")))
    time.sleep(0.005)
    at = S.now_ms()
    res = push(cm, "drivers", "crew-n8", {"name": "D Thirteen", "userId": drv["id"], "status": "active", "busId": "b2"},
               at)
    got = stored("drivers", "crew-n8")
    check("so is one without base and touched stamped after the departure, as on bc79b27: taken, the login on",
          res["applied"] == 1 and got.get("status") == "active" and not S.login_disabled(drv["id"]),
          "%r, stored %r" % (res, got))
    check("  ...stamped after the phone's own edit, as the merge added to it, so the phone pulls what it lacked",
          stamped("drivers", "crew-n8") > at and got.get("phone") == "9000000001", "stored %r, sent %s" % (got, at))

    print("\nRESULT: " + ("ALL PASS" if not FAILS else "%d FAILED -> %s" % (len(FAILS), FAILS)))
    return 1 if FAILS else 0


if __name__ == "__main__":
    sys.exit(main())
