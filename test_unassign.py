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
M1, M2, M3, M4 = ({"id": "u-m%d" % n, "role": "mechanic"} for n in (1, 2, 3, 4))


def check(label, cond, detail=""):
    print("  %s  %s" % ("ok " if cond else "FAIL", label))
    if not cond:
        if detail:
            print("        " + detail)
        FAILS.append(label)


def push(actor, rid, data):
    time.sleep(0.002)
    return S.push([{"store": "jobcards", "id": rid, "updatedAt": S.now_ms(), "data": dict(data, id=rid)}], actor)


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

    print("\nRESULT: " + ("ALL PASS" if not FAILS else "%d FAILED -> %s" % (len(FAILS), FAILS)))
    return 1 if FAILS else 0


if __name__ == "__main__":
    sys.exit(main())
