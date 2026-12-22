#!/usr/bin/env python3
"""Deferring a store to a second cursor must not lose it.

gpsevents is an order of magnitude larger than everything else and only the owner
and supervisor are sent it, so on exactly those two logins the whole app used to
wait behind ~40,000 telemetry rows before one job card appeared. The main drain now
skips them and its cursor moves PAST them -- which is only safe because a second
cursor goes back for them.

That makes "nothing is lost" the only property worth testing here, and it is tested
the brutal way: drain both cursors to exhaustion and compare the union against the
table, row for row. Also checked: that asking for a store by name cannot widen what
a login receives, since `store=` is a parameter a client controls.

    /usr/bin/python3 test_pulldefer.py
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile

os.environ["DB_PATH"] = tempfile.mktemp(suffix=".db")
for k in ("DATABASE_URL", "TURSO_URL", "TURSO_DATABASE_URL"):
    os.environ.pop(k, None)
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import sync_server as S  # noqa: E402

fails = []


def check(name, cond):
    print(("  ok  " if cond else " FAIL ") + name)
    if not cond:
        fails.append(name)


OWNER = {"id": "u-owner", "role": "owner"}
DRIVER = {"id": "u-drv", "role": "driver"}
DEFER = ["gpsevents"]
now = S.now_ms()

# A table shaped like the real one: a handful of records people actually look at,
# buried behind a wall of telemetry.
c = S.db()
c.execute("DELETE FROM records")
rev = 0
expected = set()
for i in range(5):
    rev = S._upsert_record(c, "jobcards", "j%d" % i, {"id": "j%d" % i, "updatedAt": now}, now, rev)
    expected.add(("jobcards", "j%d" % i))
for i in range(300):
    rev = S._upsert_record(c, "gpsevents", "g%d" % i, {"id": "g%d" % i, "at": now, "updatedAt": now}, now, rev)
    expected.add(("gpsevents", "g%d" % i))
for i in range(3):
    rev = S._upsert_record(c, "buses", "b%d" % i, {"id": "b%d" % i, "updatedAt": now}, now, rev)
    expected.add(("buses", "b%d" % i))
c.commit()
c.close()


def drain(actor, only=None, defer=None, start=0, cap=60):
    """Page until the server says there is no more. Returns (ids, pages, cursor)."""
    got, cursor, pages = [], start, 0
    while pages < cap:
        pages += 1
        page = S.pull(cursor, actor=actor, only=only, defer=defer)
        got += [(x["store"], x["id"]) for x in page["records"]]
        cursor = page["maxRev"]
        if not page["more"]:
            break
    return got, pages, cursor


print("The main drain leaves the deferred store alone")
main, main_pages, main_cursor = drain(OWNER, defer=DEFER)
check("it returns the records people actually open", {("jobcards", "j0"), ("buses", "b0")} <= set(main))
check("…and not one deferred record", not [x for x in main if x[0] == "gpsevents"])
check("…and its cursor still clears the whole table", main_cursor == rev)

print("\nThe deferred drain picks them up on its own cursor")
# From 0, exactly as the client does: the main cursor has already moved past these.
dfr, dfr_pages, dfr_cursor = drain(OWNER, only=DEFER)
check("it returns the deferred records", len([x for x in dfr if x[0] == "gpsevents"]) == 300)
check("…and nothing else", not [x for x in dfr if x[0] != "gpsevents"])
check("…and its cursor also clears the table", dfr_cursor == rev)

print("\nTogether they lose nothing and repeat nothing")
both = main + dfr
check("every record in the table arrives", set(both) == expected)
check("…exactly once", len(both) == len(expected))
check("…and the deferred drain really was separate work", dfr_pages >= 1 and main_pages >= 1)

print("\nThe old single drain would have returned the same set")
plain, _, plain_cursor = drain(OWNER)
check("the union matches an undeferred drain exactly", set(plain) == set(both))
check("…and reaches the same cursor", plain_cursor == rev)

print("\n`store=` cannot widen what a login receives")
# gpsevents is one of the stores a driver may never be sent. Asking for it by name
# must not hand it over.
#
# And it does move the cursor, to the end of the table. This used to say the cursor
# must NOT move, "or they would step over records they are allowed to have", but the
# cursor an only-these-stores pull returns is not the one that guards those records:
# both clients store it as lastRevDeferred, the GPS pass's own cursor, and never as
# the main one (v2/sync.js and sync.js, pullPage). Nothing in these stores can reach
# this login, so they hold all of it up to the table's end. Held at `since` instead,
# that cursor never moved, and drainPlan() ran the GPS pass again on every tick after
# a first sync: store, mechanic and driver PCs polled twice every four seconds
# (speed report of 17 Dec, #7).
check("gpsevents is denied to a driver in the first place", "gpsevents" in S._never_for(DRIVER))
page = S.pull(0, actor=DRIVER, only=DEFER)
check("a driver asking for it by name gets nothing", page["records"] == [])
check("…is told there is no more", page["more"] is False)
check("…and their GPS cursor moves to the end of the table", page["maxRev"] == rev)

d_main, _, _ = drain(DRIVER, defer=DEFER)
# `buses`, not `jobcards`: job cards are filtered per record now, which is not
# what this check is about.
check("a driver's own drain is unaffected by the defer list", {("buses", "b0")} <= set(d_main))
check("…and still carries no telemetry", not [x for x in d_main if x[0] == "gpsevents"])

print("\nA name that is not a store is harmless")
page = S.pull(0, actor=OWNER, defer=["notastore"])
check("deferring an unknown store changes nothing", len(page["records"]) > 0)
page = S.pull(0, actor=OWNER, only=["notastore"])
check("asking only for an unknown store returns nothing", page["records"] == [])

print("\nDeferring is what the client asks for, not a server default")
page = S.pull(0, actor=OWNER)
check("an undeferred pull still includes telemetry",
      any(x["store"] == "gpsevents" for x in page["records"]))

print("\nA login that never receives GPS settles to one request a tick")
# Each tick's passes come from the clients' own drainPlan(), run in node (v2/pullapply.js for this app,
# pullapply.js for the old one), and the two cursors are kept the way pullPage() keeps them in v2/sync.js
# and sync.js: an only-these-stores pass moves lastRevDeferred, a deferring pass moves lastRev, and a plain
# pass moves lastRev and lifts lastRevDeferred with it. A pass is drained while the server says there is
# more and the cursor moves. With the GPS pass's cursor held at 0 for a login that never gets GPS, every
# tick after the first sync was two requests.
NODE = shutil.which("node")


def plan(lib, main, dfr):
    out = subprocess.run([NODE, "-e", "const P = require(process.argv[1]); process.stdout.write(JSON.stringify("
                          "{plan: P.drainPlan(+process.argv[2], +process.argv[3]), first: P.FIRST_STORES}))",
                          os.path.join(HERE, lib), str(main), str(dfr)], capture_output=True, text=True, timeout=60)
    return json.loads(out.stdout)


def tick(lib, actor, cur):
    """One tick's pulls, as the client makes them. Returns how many requests it made."""
    asked = plan(lib, cur["main"], cur["dfr"])
    n = 0
    for step in asked["plan"]:
        scratch = 0
        while n < 200:
            n += 1
            if step == "first":                 # its own cursor, in memory only, thrown away after
                page = S.pull(scratch, actor=actor, only=asked["first"])
                before, scratch = scratch, max(scratch, page["maxRev"])
                moved = scratch > before
            elif step == "only":
                page = S.pull(cur["dfr"], actor=actor, only=DEFER)
                before, cur["dfr"] = cur["dfr"], max(cur["dfr"], page["maxRev"])
                moved = cur["dfr"] > before
            else:
                page = S.pull(cur["main"], actor=actor, defer=DEFER if step == "defer" else None)
                before = cur["main"]
                if page["maxRev"] > before:
                    cur["main"] = page["maxRev"]
                    if step == "plain" and page["maxRev"] > cur["dfr"]:
                        cur["dfr"] = page["maxRev"]
                moved = cur["main"] > before
            if not (page["more"] and moved):
                break
    return n


if not NODE:
    print("  NOT RUN: node is not on PATH, and the drain plan is the clients' own JavaScript")
else:
    for lib in ("v2/pullapply.js", "pullapply.js"):
        for actor in (DRIVER, {"id": "u-st", "role": "store"}, {"id": "u-mech", "role": "mechanic"}, OWNER):
            cur = {"main": 0, "dfr": 0}
            tick(lib, actor, cur)               # the first sync
            idle = [tick(lib, actor, cur) for _ in range(3)]
            gets_gps = "gpsevents" not in S._never_for(actor)
            check("%s, %s: after the first sync, each idle tick is one request (%s)%s"
                  % (lib, actor["role"], idle, "" if gets_gps else ", though it never gets GPS"),
                  idle == [1, 1, 1])

print()
if fails:
    print("%d FAILED:" % len(fails))
    for f in fails:
        print("  - " + f)
    sys.exit(1)
print("all ok")
