#!/usr/bin/env python3
"""A mechanic taken off a job card is sent the change that took them off.

The server-bugs report of 17 Dec, W3. A mechanic's pull is narrowed to the cards they are on, and that is
judged on the card as it stands. So the write that moved a card from one mechanic to another no longer
matched the first mechanic's filter: their cursor moved past it with nothing sent, their phone went on
showing the card as theirs, and their next save to it was refused "you are not on this job".

What must hold:
  - the server keeps, on the card, who was on it and is not now (`prevAssignees`), and a mechanic's pull
    matches that list as well as the crew. The mechanic taken off is sent the change, and the copy they
    get names the new crew, not them, so their phone's own-cards rule (Next's guard(), the old app's
    isOnJob(), both reading the crew as v2_perms.job_crew_ids does) drops it from their list.
  - a phone that was off while the card changed hands twice still gets the change that concerned it.
  - the list is the server's: what a body says about it is never taken, a mechanic put back on the card
    leaves it, and a mechanic who was never on the card is still never sent it.
  - the list is never what lets an older write in (review of 18 Dec, F1). Working it out changed the
    payload of nearly every write once a card's crew had changed, and push() stamps a payload its guards
    changed above the stored row and applies it: the store's copy from before a move, pushed after it,
    put the old crew back, and the remark and priority with it. A write without base and touched (v1,
    and every phone today) stamped older than the stored card is refused "stale", as on bc79b27, whether
    its copy predates the list or carries an older one. A move sent again after its answer was lost is
    taken as the replay it is, not refused.

Drives push() and pull() against a throwaway SQLite file. test_pg_live.py runs the same reassignment on
Postgres, whose query is written differently.

    /usr/bin/python3 test_unassign.py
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
import v2_perms as P  # noqa: E402

FAILS = []
SUP = {"id": "u-sup", "role": "supervisor"}
STORE = {"id": "u-st", "role": "store"}
M1, M2, M3, M4 = ({"id": "u-m%d" % n, "role": "mechanic"} for n in (1, 2, 3, 4))


def check(label, cond, detail=""):
    print("  %s  %s" % ("ok " if cond else "FAIL", label))
    if not cond:
        if detail:
            print("        " + detail)
        FAILS.append(label)


def push(actor, rid, data, upd=None):
    """One card, as a phone sends it, stamped now unless `upd` says when the phone saved it."""
    time.sleep(0.002)
    return S.push([{"store": "jobcards", "id": rid, "updatedAt": upd or S.now_ms(),
                    "data": dict(S.json.loads(S.json.dumps(data)), id=rid)}], actor)


def drain(actor, since=0):
    """Pull page after page from `since`, as a phone does: ({id: card} of the job cards sent, the cursor)."""
    got = {}
    for _ in range(100):
        page = S.pull(since, actor=actor)
        for r in page["records"]:
            if r["store"] == "jobcards":
                got[r["id"]] = r["data"]
        since = page["maxRev"]
        if not page["more"]:
            return got, since
    raise RuntimeError("pull never reached the end")


def stored(rid):
    c = S.db()
    try:
        row = c.execute("SELECT data FROM records WHERE store='jobcards' AND id=?", (rid,)).fetchone()
    finally:
        c.close()
    return S.json.loads(row[0]) if row else None


def crew(card):
    return P.job_crew_ids(card)


def main():
    S.bootstrap()
    card = {"busId": "b1", "problem": "gearbox", "status": "open", "assignees": [{"userId": M1["id"]}]}

    print("The supervisor moves a card from one mechanic to another (the report's run)")
    push(SUP, "jc-r", card)
    had, at_m1 = drain(M1)
    _, at_m2 = drain(M2)
    _, at_m3 = drain(M3)
    check("u-m1 has the card while they are on it", "jc-r" in had)
    res = push(SUP, "jc-r", dict(card, assignees=[{"userId": M2["id"]}]))
    check("the move lands", res["applied"] == 1, "%r" % res)
    got, end = drain(M1, at_m1)
    check("u-m1's next pull sends them the change that took them off", "jc-r" in got,
          "sent %r, cursor %s -> %s" % (sorted(got), at_m1, end))
    check("  ...and the copy they get names the new crew, not them, so their own-cards rule drops it",
          crew(got.get("jc-r")) == [M2["id"]], "crew %r" % crew(got.get("jc-r")))
    got, _ = drain(M2, at_m2)
    check("u-m2, now on it, gets it", crew(got.get("jc-r")) == [M2["id"]], "sent %r" % sorted(got))
    got, _ = drain(M3, at_m3)
    check("u-m3, never on it, is not sent it", "jc-r" not in got, "sent %r" % sorted(got))
    check("the server keeps who was taken off, on the card", stored("jc-r").get("prevAssignees") == [M1["id"]],
          "stored %r" % stored("jc-r").get("prevAssignees"))
    res = push(M1, "jc-r", dict(had["jc-r"], afterPhotos=["https://x/u/a.jpg"]))
    check("a save from u-m1's old copy is still refused: they are not on the job",
          [r.get("reason") for r in res["refused"]] == ["you are not on this job"], "%r" % res)

    print("\nA phone that was off while the card changed hands twice")
    push(SUP, "jc-r", dict(card, assignees=[{"userId": M3["id"]}], problem="gearbox, second look"))
    got, _ = drain(M1, at_m1)
    check("u-m1, pulling from where they were before the first move, still gets the card",
          crew(got.get("jc-r")) == [M3["id"]], "sent %r" % sorted(got))
    got, _ = drain(M2, at_m2)
    check("u-m2, taken off by the second move, gets it", crew(got.get("jc-r")) == [M3["id"]],
          "sent %r" % sorted(got))
    check("both are kept as taken off", stored("jc-r").get("prevAssignees") == [M1["id"], M2["id"]],
          "stored %r" % stored("jc-r").get("prevAssignees"))

    print("\nThe list is the server's")
    push(SUP, "jc-r", dict(stored("jc-r"), prevAssignees=[M1["id"], M2["id"], M4["id"]], status="open"))
    check("a body naming somebody never on the card is not taken",
          stored("jc-r").get("prevAssignees") == [M1["id"], M2["id"]], "stored %r" % stored("jc-r").get("prevAssignees"))
    got, _ = drain(M4)
    check("  ...and u-m4 is not sent the card", "jc-r" not in got, "sent %r" % sorted(got))
    push(SUP, "jc-r", dict(stored("jc-r"), prevAssignees=[]))
    check("nor is a body that clears it", stored("jc-r").get("prevAssignees") == [M1["id"], M2["id"]],
          "stored %r" % stored("jc-r").get("prevAssignees"))
    push(SUP, "jc-r", dict(stored("jc-r"), assignees=[{"userId": M3["id"]}, {"userId": M1["id"]}]))
    check("u-m1 put back on the card is crew again, and leaves the list",
          stored("jc-r").get("prevAssignees") == [M2["id"]] and M1["id"] in crew(stored("jc-r")),
          "stored %r" % stored("jc-r"))
    push(SUP, "jc-other", dict(card, assignees=[{"userId": M3["id"]}]))
    push(SUP, "jc-other", dict(card, assignees=[{"userId": M3["id"]}], problem="brakes too"))
    check("a card whose crew never changed carries no list at all", "prevAssignees" not in stored("jc-other"),
          "stored %r" % stored("jc-other"))
    push(SUP, "jc-other", {"busId": "b1", "problem": "brakes, and the horn", "status": "open"})
    check("a write that leaves the crew out (an older build's) keeps the crew, and lists nobody as taken off",
          crew(stored("jc-other")) == [M3["id"]] and "prevAssignees" not in stored("jc-other"),
          "stored %r" % stored("jc-other"))
    push(SUP, "jc-forged", dict(card, assignees=[{"userId": M3["id"]}], prevAssignees=[M4["id"]]))
    check("  ...even when a new card's body names one", "prevAssignees" not in stored("jc-forged"),
          "stored %r" % stored("jc-forged"))

    print("\nThe list never lets an older write in (review of 18 Dec, F1; v1 and phones without base and touched)")
    part = [{"id": "pr-1", "partId": "p-1", "qty": 1}]
    push(SUP, "jc-s", dict(card, remark="r0"))
    copy = drain(STORE)[0]["jc-s"]                   # the store's PC has the card
    edited = S.now_ms()                              # and adds a part request offline, before the move
    push(SUP, "jc-s", dict(stored("jc-s"), assignees=[{"userId": M2["id"]}], remark="r1 moved to m2",
                           priority="high"))
    res = push(STORE, "jc-s", dict(copy, partRequests=part), edited)
    got = stored("jc-s")
    check("the store's copy from before the move, pushed after it, stamped older: refused stale",
          [r.get("reason") for r in res["refused"]] == ["stale"] and res["applied"] == 0, "%r" % res)
    check("  ...and the card keeps the move: the crew, the remark, the priority and who was taken off",
          crew(got) == [M2["id"]] and got.get("remark") == "r1 moved to m2" and got.get("priority") == "high"
          and got.get("prevAssignees") == [M1["id"]], "stored %r" % got)
    push(SUP, "jc-t", card)
    push(SUP, "jc-t", dict(stored("jc-t"), assignees=[{"userId": M2["id"]}]))
    copy = drain(STORE)[0]["jc-t"]                   # a copy that carries the list
    edited = S.now_ms()
    push(SUP, "jc-t", dict(stored("jc-t"), assignees=[{"userId": M3["id"]}], remark="moved to m3"))
    res = push(STORE, "jc-t", dict(copy, partRequests=part), edited)
    got = stored("jc-t")
    check("a copy carrying an older list, pushed after the next move, stamped older: refused stale",
          [r.get("reason") for r in res["refused"]] == ["stale"] and res["applied"] == 0, "%r" % res)
    check("  ...and the card keeps that move", crew(got) == [M3["id"]] and got.get("remark") == "moved to m3"
          and got.get("prevAssignees") == [M1["id"], M2["id"]], "stored %r" % got)
    push(SUP, "jc-u", card)
    time.sleep(0.005)                                # saved after the card was made, by the clock
    moved, at = dict(stored("jc-u"), assignees=[{"userId": M2["id"]}]), S.now_ms()
    res = push(SUP, "jc-u", moved, at)
    kept = stored("jc-u")
    again = push(SUP, "jc-u", moved, at)
    check("a move whose answer was lost, sent again with its own stamp: both applied, nothing refused",
          res["applied"] == 1 and again["applied"] == 1 and not res["refused"] and not again["refused"],
          "%r then %r" % (res, again))
    check("  ...taken as the replay it is: the card is as the first one left it, not written again",
          stored("jc-u") == kept and kept.get("prevAssignees") == [M1["id"]], "%r, then %r" % (kept, stored("jc-u")))

    print("\nRESULT: " + ("ALL PASS" if not FAILS else "%d FAILED -> %s" % (len(FAILS), FAILS)))
    return 1 if FAILS else 0


if __name__ == "__main__":
    sys.exit(main())
