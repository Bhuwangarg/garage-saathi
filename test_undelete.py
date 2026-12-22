#!/usr/bin/env python3
"""A deleted record stays deleted, unless someone who may delete it brings it back.

The server-bugs report of 17 Dec, W1. Deleting a job card is the owner's alone, but nothing stopped a later
write that was not a delete from undoing it: `_deleted` is never carried over from the stored copy, so that
un-deleting stays possible, and nothing asked who was un-deleting. The owner deleted a duplicate card, a
mechanic's phone that had not pulled the delete yet synced a photo onto its copy, and the server answered
applied: the card was live again, still carrying the owner's deletedBy.

What must hold:
  - a write that is not a delete, to a record stored as deleted, is judged as that person deleting the record
    would be. The mechanic's photo, the storekeeper's part and the supervisor's edit are refused, in words
    and by name, and the card stays deleted. The owner, who may delete a card, may bring it back.
  - the same holds for a login's roster record (`users`), whose delete is the owner's alone.
  - where a store has no rule of its own about deleting, whoever may write a record may still bring it back
    (a bus, a crew record), and a delete sent again over a delete still lands.

Drives push() against a throwaway SQLite file.

    /usr/bin/python3 test_undelete.py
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
SUP = {"id": "u-sup", "role": "supervisor"}
STORE = {"id": "u-st", "role": "store"}
MECH = {"id": "u-m1", "role": "mechanic"}
CREWM = {"id": "u-cm", "role": "crewmanager"}


def check(label, cond, detail=""):
    print("  %s  %s" % ("ok " if cond else "FAIL", label))
    if not cond:
        if detail:
            print("        " + detail)
        FAILS.append(label)


def push(actor, store, rid, data):
    time.sleep(0.002)
    return S.push([{"store": store, "id": rid, "updatedAt": S.now_ms(), "data": dict(data, id=rid)}], actor)


def stored(store, rid):
    c = S.db()
    try:
        row = c.execute("SELECT data FROM records WHERE store=? AND id=?", (store, rid)).fetchone()
    finally:
        c.close()
    return S.json.loads(row[0]) if row else None


def reasons(res):
    return [r.get("reason") for r in res.get("refused") or []]


def refused_as_deleted(res):
    """Refused by name, with a sentence a person can read that says the record was deleted -- not the
    one-word "stale", which a phone takes as "re-apply and send again"."""
    why = reasons(res)
    return res["applied"] == 0 and len(why) == 1 and "deleted" in (why[0] or "") and " " in (why[0] or "")


def main():
    S.bootstrap()

    print("The owner deletes a job card that a mechanic's phone still holds")
    card = {"busId": "b1", "problem": "duplicate card", "status": "open",
            "assignees": [{"userId": MECH["id"]}], "labourHours": 3}
    push(SUP, "jobcards", "jc-dup", card)
    held = stored("jobcards", "jc-dup")            # the mechanic's copy, from before the delete
    res = push(OWNER, "jobcards", "jc-dup", dict(held, _deleted=True, deletedBy=OWNER["id"],
                                                 deletedAt=S.now_ms(), deleteReason=""))
    check("the owner's delete lands", res["applied"] == 1 and stored("jobcards", "jc-dup").get("_deleted") is True,
          "%r" % res)

    res = push(MECH, "jobcards", "jc-dup", dict(held, afterPhotos=["https://x/u/after.jpg"]))
    check("the mechanic's photo, synced later from the old copy, is refused, saying it was deleted",
          refused_as_deleted(res), "%r" % res)
    card_now = stored("jobcards", "jc-dup")
    check("  ...and the card stays deleted, without the photo",
          card_now.get("_deleted") is True and not card_now.get("afterPhotos"), "stored %r" % card_now)
    res = push(STORE, "jobcards", "jc-dup", dict(held, partsUsed=[{"partId": "p-1", "qty": 1, "cost": 100}]))
    check("the storekeeper's part on the old copy is refused the same way", refused_as_deleted(res), "%r" % res)
    res = push(SUP, "jobcards", "jc-dup", dict(held, problem="duplicate card, see jc-1"))
    check("so is the supervisor's edit: deleting a card is the owner's alone", refused_as_deleted(res), "%r" % res)
    check("  ...and the card is still deleted", stored("jobcards", "jc-dup").get("_deleted") is True,
          "stored %r" % stored("jobcards", "jc-dup"))
    res = push(OWNER, "jobcards", "jc-dup", dict(stored("jobcards", "jc-dup"), _deleted=True,
                                                 deleteReason="duplicate of jc-1"))
    check("a delete sent again over the delete still lands", res["applied"] == 1, "%r" % res)
    res = push(OWNER, "jobcards", "jc-dup", dict(held, problem="not a duplicate after all"))
    check("the owner, who may delete a card, may bring it back", res["applied"] == 1
          and not stored("jobcards", "jc-dup").get("_deleted"), "%r" % res)

    print("\nThe owner deletes a login; a supervisor's phone still shows its tile")
    pin = S.random_pin()
    mech2 = S.create_user("Imran", "mechanic", pin)
    with S._lock:                                  # what /auth/users/delete does
        c = S.db()
        c.execute("DELETE FROM users WHERE id=?", (mech2["id"],))
        S._upsert_record(c, "users", mech2["id"], {"id": mech2["id"], "_deleted": True}, S.now_ms(), S._base_rev(c))
        c.commit()
        c.close()
    res = push(SUP, "users", mech2["id"], {"name": "Imran", "role": "mechanic"})
    check("the supervisor's write of the tile is refused, saying it was deleted", refused_as_deleted(res),
          "%r" % res)
    check("  ...and the login stays deleted", stored("users", mech2["id"]).get("_deleted") is True,
          "stored %r" % stored("users", mech2["id"]))

    print("\nA store with no rule of its own about deleting")
    push(SUP, "buses", "bus-9", {"regNo": "RJ14 PA 9999"})
    res = push(SUP, "buses", "bus-9", {"regNo": "RJ14 PA 9999", "_deleted": True})
    check("a supervisor deletes a bus", res["applied"] == 1 and stored("buses", "bus-9").get("_deleted") is True,
          "%r" % res)
    res = push(SUP, "buses", "bus-9", {"regNo": "RJ14 PA 9999"})
    check("  ...and may bring it back", res["applied"] == 1 and not stored("buses", "bus-9").get("_deleted"),
          "%r" % res)
    push(CREWM, "drivers", "crew-9", {"name": "Ramesh", "status": "active"})
    push(CREWM, "drivers", "crew-9", {"name": "Ramesh", "status": "active", "_deleted": True})
    res = push(CREWM, "drivers", "crew-9", {"name": "Ramesh", "status": "active"})
    check("a crew manager brings back a crew record they deleted",
          res["applied"] == 1 and not stored("drivers", "crew-9").get("_deleted"), "%r" % res)

    print("\nRESULT: " + ("ALL PASS" if not FAILS else "%d FAILED -> %s" % (len(FAILS), FAILS)))
    return 1 if FAILS else 0


if __name__ == "__main__":
    sys.exit(main())
