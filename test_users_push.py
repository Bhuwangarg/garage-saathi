#!/usr/bin/env python3
"""/push to `users` keeps the rules /auth/users, /auth/users/rename and /auth/users/delete keep.

The server-bugs report of 17 Dec, S2. The roster record is what every device draws its sign-in tiles and its
names from. /auth/users/rename refuses a supervisor renaming the owner, and /auth/users/delete is the owner's
alone, but `users` is writable through /push by the owner and the supervisor with no rule of its own: a
supervisor's one push renamed the owner "Fake Owner" and tombstoned a mechanic's tile, and a storekeeper's
device showed both.

The store cannot simply be closed: the old app pushes the roster row after each of those endpoints, and both
apps push a new crew login's row before /auth/register-roster makes the login. So /push keeps the endpoints'
rules instead:
  - delete (a tombstone): the owner only, never their own account, never the last owner;
  - rename: an owner account by the owner only; any other account by the owner or a supervisor;
  - a login the server holds keeps the role it was made with, whatever the record says (no endpoint
    changes a role, and rename writes it from the login);
  - a row for a login not made yet is judged as /auth/users judges making one: a supervisor only for the
    roles a supervisor may create.
And what the apps do today still lands: the row pushed after a create, a rename, a delete; a crew login's row
from Next's logins sheet.

Keeping the role never lets an older write in (found beside F2 of the review of 18 Dec). Putting the login's
role back on a copy that said another one changed the payload, and push() stamped any changed payload above
the stored row: a copy edited before the owner renamed the login came in over the rename. bc79b27 refused it
as stale, and so does this. One that wins on its own stamp is still stamped above it, so its sender pulls the
role back, and the same push sent again is a replay.

A crew login the owner deleted comes back by the owner's row only, and /auth/register-roster names the ones it
left alone for that reason: the sheet that asked can then say who can bring one back, instead of "try again".

Drives push() against a throwaway SQLite file. Logins are made here with random PINs that are never printed.

    /usr/bin/python3 test_users_push.py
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


def check(label, cond, detail=""):
    print("  %s  %s" % ("ok " if cond else "FAIL", label))
    if not cond:
        if detail:
            print("        " + detail)
        FAILS.append(label)


def login(name, role):
    return dict(S.create_user(name, role, S.random_pin()))


def push(actor, rid, data, upd=None):
    time.sleep(0.002)
    return S.push([{"store": "users", "id": rid, "updatedAt": S.now_ms() if upd is None else upd,
                    "data": json.loads(json.dumps(dict(data, id=rid)))}], actor)


def roster(rid):
    c = S.db()
    try:
        row = c.execute("SELECT data FROM records WHERE store='users' AND id=?", (rid,)).fetchone()
    finally:
        c.close()
    return json.loads(row[0]) if row else None


def stamped(rid):
    c = S.db()
    try:
        return c.execute("SELECT updatedAt FROM records WHERE store='users' AND id=?", (rid,)).fetchone()[0]
    finally:
        c.close()


def reasons(res):
    return [r.get("reason") for r in res.get("refused") or []]


def main():
    S.bootstrap()
    owner, sup, sup2 = login("Bhuwan", "owner"), login("Vajid", "supervisor"), login("Second Sup", "supervisor")
    mech, mech2, store = login("Mukesh", "mechanic"), login("Imran", "mechanic"), login("Suresh", "store")
    owner_act = {"id": owner["id"], "role": "owner"}
    sup_act = {"id": sup["id"], "role": "supervisor"}

    print("A supervisor, through /push, as the report did it")
    res = push(sup_act, owner["id"], {"name": "Fake Owner", "role": "owner"})
    check("renaming the owner is refused, as /auth/users/rename refuses it",
          res["applied"] == 0 and reasons(res) == ["only the owner can rename an owner account"], "%r" % res)
    check("  ...and every device still gets the owner's name", roster(owner["id"]).get("name") == "Bhuwan",
          "%r" % roster(owner["id"]))
    res = push(sup_act, mech2["id"], {"name": "Imran", "role": "mechanic", "_deleted": True})
    check("tombstoning a mechanic's tile is refused, as /auth/users/delete refuses it",
          res["applied"] == 0 and reasons(res) == ["only the owner can delete a login"], "%r" % res)
    check("  ...and the mechanic's tile stays", not roster(mech2["id"]).get("_deleted"), "%r" % roster(mech2["id"]))
    res = push(sup_act, mech["id"], {"name": "Mukesh", "role": "owner"})
    check("a mechanic's row sent with the owner's role is taken with the mechanic's role kept",
          roster(mech["id"]).get("role") == "mechanic", "%r %r" % (res, roster(mech["id"])))
    res = push(sup_act, "u-new-boss", {"name": "New Boss", "role": "owner"})
    check("a row for an owner login not made yet is refused, as /auth/users refuses making one",
          res["applied"] == 0 and reasons(res) == ["only the owner can create that role"], "%r" % res)
    res = push(sup_act, "u-new-cm", {"name": "New CM", "role": "crewmanager"})
    check("  ...and one for a crew manager", res["applied"] == 0, "%r" % res)
    push(owner_act, "u-cm-waiting", {"name": "CM Waiting", "role": "crewmanager"})
    res = S.push([{"store": "users", "id": "u-cm-waiting", "updatedAt": S.now_ms() + 1,
                   "data": {"id": "u-cm-waiting", "name": "Renamed"}}], sup_act)
    check("  ...and a rename of the owner's crew manager row that leaves the role out (the stored one counts)",
          res["applied"] == 0 and reasons(res) == ["only the owner can create that role"], "%r" % res)
    res = push(sup_act, owner["id"], {"name": "Bhuwan", "role": "owner", "lastLoginAt": 1})
    check("a copy of the owner's row that keeps the name is taken: it renames nothing, as the endpoint has it",
          res["applied"] == 1 and roster(owner["id"]).get("name") == "Bhuwan", "%r" % res)

    print("\nWhat the endpoints let a supervisor do, /push lets them do")
    res = push(sup_act, mech["id"], {"name": "Mukesh Kumar", "role": "mechanic"})
    check("renaming a mechanic", res["applied"] == 1 and roster(mech["id"]).get("name") == "Mukesh Kumar", "%r" % res)
    res = push(sup_act, sup2["id"], {"name": "Second Supervisor", "role": "supervisor"})
    check("renaming another supervisor", res["applied"] == 1, "%r" % res)
    res = push(sup_act, "u-d-new", {"name": "New Driver", "role": "driver"})
    check("the row of a crew login not made yet (Next's logins sheet, the old app's crew logins)",
          res["applied"] == 1, "%r" % res)
    made = S.create_user("Raju", "mechanic", S.random_pin())
    res = push(sup_act, made["id"], made)
    check("the old app's push of the row /auth/users has just made", res["applied"] == 1, "%r" % res)
    out = S.rename_user(store["id"], "Suresh Store")
    res = push(sup_act, store["id"], {"name": out["name"], "role": "store"})
    check("the old app's push of the row /auth/users/rename has just renamed", res["applied"] == 1, "%r" % res)

    print("\nThe owner, through /push")
    res = push(owner_act, owner["id"], {"name": "Owner Renamed", "role": "owner"})
    check("renames their own account", res["applied"] == 1 and roster(owner["id"]).get("name") == "Owner Renamed",
          "%r" % res)
    res = push(owner_act, mech2["id"], {"name": "Imran", "role": "mechanic", "_deleted": True})
    check("tombstones a mechanic's tile", res["applied"] == 1 and roster(mech2["id"]).get("_deleted"), "%r" % res)
    res = push(owner_act, mech["id"], {"name": "Mukesh Kumar", "role": "supervisor"})
    check("a mechanic's row sent with another role keeps the login's role: no endpoint changes one",
          roster(mech["id"]).get("role") == "mechanic", "%r %r" % (res, roster(mech["id"])))
    res = push(owner_act, "u-new-x", {"name": "X", "role": "admin"})
    check("a row for a login not made yet, with a role there is no such thing as, is refused as /auth/users has it",
          res["applied"] == 0 and reasons(res) == ["unknown role"], "%r" % res)
    res = push(owner_act, owner["id"], {"name": "Owner Renamed", "role": "owner", "_deleted": True})
    check("but not their own, as /auth/users/delete refuses it",
          res["applied"] == 0 and reasons(res) == ["you cannot delete the account you are signed in with"], "%r" % res)
    other_owner = {"id": "u-not-a-login", "role": "owner"}
    res = push(other_owner, owner["id"], {"name": "Owner Renamed", "role": "owner", "_deleted": True})
    check("nor the last owner's", res["applied"] == 0 and reasons(res) == [
        "that is the last owner \u2014 the garage would be locked out"], "%r" % res)
    with S._lock:
        c = S.db()
        c.execute("DELETE FROM users WHERE id=?", (sup2["id"],))
        S._upsert_record(c, "users", sup2["id"], {"id": sup2["id"], "_deleted": True}, S.now_ms(), S._base_rev(c))
        c.commit()
        c.close()
    time.sleep(0.002)
    res = S.push([{"store": "users", "id": sup2["id"], "updatedAt": S.now_ms(),
                   "data": {"id": sup2["id"], "name": "Second Supervisor", "role": "supervisor", "_deleted": True}}],
                 owner_act)
    check("the old app's tombstone push after /auth/users/delete lands", res["applied"] == 1, "%r" % res)

    print("\nKeeping the role never lets an older write in (found beside F2 of the review of 18 Dec)")
    drv = login("Ramesh Driver", "driver")
    copy = roster(drv["id"])
    time.sleep(0.005)
    edited = S.now_ms()                       # a device edits its copy offline, and its copy says another role
    time.sleep(0.005)
    S.rename_user(drv["id"], "Ramesh Kumar")  # the owner renames the login since
    res = push(owner_act, drv["id"], dict(copy, name="Ramesh D", role="conductor"), upd=edited)
    check("a copy from before the rename that says another role is refused as stale, as bc79b27 had it",
          res["applied"] == 0 and reasons(res) == ["stale"], "%r" % res)
    check("  ...and the rename stands, with the login's role",
          roster(drv["id"]).get("name") == "Ramesh Kumar" and roster(drv["id"]).get("role") == "driver",
          "%r" % roster(drv["id"]))
    again = dict(roster(drv["id"]), name="Ramesh K", role="conductor")
    sent = S.now_ms() + 1
    res = push(owner_act, drv["id"], again, upd=sent)
    kept = roster(drv["id"])
    check("one that wins on its own stamp lands, with the login's role",
          res["applied"] == 1 and kept.get("name") == "Ramesh K" and kept.get("role") == "driver",
          "%r %r" % (res, kept))
    check("  ...stamped above the stamp it was sent with, so its sender pulls the role back",
          stamped(drv["id"]) > sent, "%r %r" % (stamped(drv["id"]), sent))
    res = push(owner_act, drv["id"], again, upd=sent)
    check("  ...and the same push sent again, its answer lost, is taken as the replay it is",
          res["applied"] == 1 and not res["refused"] and roster(drv["id"]) == kept,
          "%r %r" % (res, roster(drv["id"])))

    print("\nA crew login the owner deleted: only the owner brings it back, and the answer says whose it was")
    # Next's logins sheet pushes the roster row, then asks /auth/register-roster for the PIN. For somebody who may
    # not bring a login back the push is refused and no PIN is made; the sheet can only say why if it is told.
    row = {"name": "Kishan", "role": "conductor"}
    crew = [dict(row, id="u-c-gone"), {"id": "u-c-new", "name": "New Conductor", "role": "conductor"}]
    push(owner_act, "u-c-gone", dict(row, _deleted=True))
    res = push(sup_act, "u-c-gone", row)
    check("a supervisor's row for it is refused, and it stays deleted",
          res["applied"] == 0 and reasons(res) == [
              "this was deleted, and only someone who may delete it can bring it back"]
          and roster("u-c-gone").get("_deleted"), "%r" % res)
    pins, gone = {}, []
    made = S.register_roster(crew, pins_out=pins, deleted_out=gone)
    check("the roster call makes no login for it, names it as deleted, and makes the other one",
          made == 1 and set(pins) == {"u-c-new"} and gone == ["u-c-gone"], "%r %r %r" % (made, sorted(pins), gone))
    res = push(owner_act, "u-c-gone", row)
    check("the owner's row for it brings it back", res["applied"] == 1 and not roster("u-c-gone").get("_deleted"),
          "%r" % res)
    pins, gone = {}, []
    made = S.register_roster(crew[:1], pins_out=pins, deleted_out=gone)
    check("  ...and the roster call then makes its login, with a PIN of its own",
          made == 1 and set(pins) == {"u-c-gone"} and gone == [], "%r %r %r" % (made, sorted(pins), gone))

    print("\nRESULT:" + ("ALL PASS" if not FAILS else "%d FAILED -> %s" % (len(FAILS), FAILS)))
    return 1 if FAILS else 0


if __name__ == "__main__":
    sys.exit(main())
