#!/usr/bin/env python3
"""The office login reads crew performance and can change nothing.

The point of the role is that somebody in the office can see how the drivers
are doing without being able to touch the roster, the ratings, or anybody's
Aadhaar. Each of those is a separate guard, so each is tested separately.

    /usr/bin/python3 test_office.py
"""
import os
import sys
import tempfile

os.environ["DB_PATH"] = tempfile.mktemp(suffix=".db")
for k in ("DATABASE_URL", "TURSO_URL", "TURSO_DATABASE_URL"):
    os.environ.pop(k, None)
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import sync_server as S  # noqa: E402

fails = []
OFFICE = {"id": "u-off", "role": "office"}
OWNER = {"id": "u-own", "role": "owner"}


def check(name, cond):
    print(("  ok  " if cond else " FAIL ") + name)
    if not cond:
        fails.append(name)


def push(actor, store, rid, data):
    return S.push([{"store": store, "id": rid, "data": dict(data, id=rid)}], actor)


def ok(res):
    return bool(res.get("applied"))


print("The role exists and is spelled the same everywhere")
check("office is a known role", "office" in S.ALL_ROLES)
check("and is NOT given PII", "office" not in S.PII_ROLES)

print("\nIt cannot write anything that matters")
check("cannot change a crew record", not ok(push(OFFICE, "drivers", "d-1", {"name": "Ramesh", "role": "driver"})))
check("cannot write a review", not ok(push(OFFICE, "rbreviews", "rv-1", {"stars": 5})))
check("cannot touch a bus", not ok(push(OFFICE, "buses", "b-1", {"regNo": "RJ14 0001"})))
check("cannot open a job card", not ok(push(OFFICE, "jobcards", "j-1", {"busId": "b-1", "problem": "x", "status": "open"})))
check("cannot issue stock", not ok(push(OFFICE, "ledger", "l-1", {"partId": "p1", "type": "out", "qty": 1})))
check("cannot name a redBus review as a crew member", not ok(push(OFFICE, "rbalias", "a-1", {"name": "Ramesh"})))
check("cannot assign a bus through the duty log", not ok(push(OFFICE, "dutylog", "dl-1", {"crewId": "d-1", "busId": "b-1"})))

print("\nThe conversation log is its one real write")
check("it can record a conversation", ok(push(OFFICE, "crewnotes", "cn-1",
      {"crewId": "d-9", "at": S.now_ms(), "kind": "warned", "text": "Spoke about three one-star reviews."})))
check("a note must say who it is about", not ok(push(OFFICE, "crewnotes", "cn-2", {"text": "something"})))
check("and must say what was said", not ok(push(OFFICE, "crewnotes", "cn-3", {"crewId": "d-9", "text": "  "})))
# Append-only: the note everybody remembers is the one changed after the argument.
check("it cannot be edited afterwards", not ok(push(OFFICE, "crewnotes", "cn-1",
      {"crewId": "d-9", "text": "Actually it was fine."})))
check("nor by the owner", not ok(push(OWNER, "crewnotes", "cn-1", {"crewId": "d-9", "text": "Rewritten."})))
check("nor deleted", not ok(push(OFFICE, "crewnotes", "cn-1", {"crewId": "d-9", "text": "x", "_deleted": True})))
stored_note = next((r["data"] for r in S.pull(0, actor=OWNER).get("records", []) if r["id"] == "cn-1"), None)
check("the note kept its first wording", stored_note and "three one-star" in stored_note.get("text", ""))
check("and the author is the signed-in login, not the body", stored_note and stored_note.get("by") == "u-off")
# A driver must not receive notes about anybody, including themselves.
DRV = {"id": "u-d1", "role": "driver"}
drv_sees = [r for r in S.pull(0, actor=DRV).get("records", []) if r["store"] == "crewnotes"]
check("a driver receives no conversation notes at all", not drv_sees)
mech_sees = [r for r in S.pull(0, actor={"id": "u-m1", "role": "mechanic"}).get("records", []) if r["store"] == "crewnotes"]
check("neither does a mechanic", not mech_sees)
off_sees = [r for r in S.pull(0, actor=OFFICE).get("records", []) if r["store"] == "crewnotes"]
check("the office does receive them", len(off_sees) == 1)

print("\nThe two things it may write")
check("its own attendance", ok(push(OFFICE, "attendance", "att-1", {"userId": "u-off", "type": "in", "at": S.now_ms()})))
check("and the usage counter every login writes", ok(push(OFFICE, "usage", "us-1", {"screen": "home", "n": 1})))

print("\nA driver's private details never reach it")
S.push([{"store": "drivers", "id": "d-9", "data": {
    "id": "d-9", "name": "Ramesh", "role": "driver", "phone": "9876543210",
    "license": "RJ14 2019 0001234", "salaryMonthly": 22000, "address": "Jaipur",
    "docs": {"aadhaar": {"number": "123412341234"}}}}], OWNER)
got = S.pull(0, actor=OFFICE)
rec = next((r["data"] for r in got.get("records", []) if r["id"] == "d-9"), None)
check("the office does receive the crew member", rec is not None)
if rec:
    for field in ("phone", "license", "salaryMonthly", "address", "docs"):
        check("  %s is stripped out" % field, not rec.get(field))
    check("  but the name survives, or the screen is useless", rec.get("name") == "Ramesh")

owner_rec = next((r["data"] for r in S.pull(0, actor=OWNER).get("records", []) if r["id"] == "d-9"), None)
check("the owner still sees the whole record", bool(owner_rec and owner_rec.get("license")))
# A paper saved before its photo was up left the photo's link beside `docs`, in a field named by its way there (Saathi
# Next until 22 Dec 2026). The server carries a field it holds, so the records keep it; it is as private as the paper.
S.push([{"store": "drivers", "id": "d-9", "data": {"id": "d-9", "docs.aadhaar.photo": "/uploads/" + "0" * 32 + ".jpg"}}], OWNER)
old_link = {who["id"]: next((r["data"] for r in S.pull(0, actor=who).get("records", []) if r["id"] == "d-9"), None) or {}
            for who in (OFFICE, OWNER)}
check("a paper's photo link that an older app wrote beside the papers is stripped out too",
      old_link["u-off"].get("name") == "Ramesh" and not any(k.startswith("docs") for k in old_link["u-off"]))
check("  and the owner has it still (the check runs what it names)", "docs.aadhaar.photo" in old_link["u-own"])

print("\nThe reviews reach it, which are the whole point of the screen")
# Written straight into the store: these arrive from the redPro ingest and the ITS
# lookup, not through push(), so a test that pushed them would only prove the write
# guards work. What is under test is what pull() hands back.
_c = S.db()
_now = S.now_ms()
_rev = _c.execute("SELECT COALESCE(MAX(rev),0) FROM records").fetchone()[0]
for _st, _rid, _d in (
        # Carries what a real redPro review carries -- the booking is in here.
        ("rbreviews",    "rv-9", {"id": "rv-9", "stars": 1, "text": "Driver drove rashly", "at": _now,
                                  "pnr": "TR99881", "tin": "TIN-5", "seats": ["A1", "A2"],
                                  "fare": "3149", "boardAt": "Jaipur Sindhi Camp",
                                  "comment": "Driver drove rashly", "tags": ["staff"]}),
        ("rbassign",     "as-9", {"id": "as-9", "rv": "rv-9", "crewId": "d-9"}),
        ("rbreviewai",   "ai-9", {"id": "ai-9", "rv": "rv-9", "faults": ["driver"]}),
        ("rbcomplaints", "cp-9", {"id": "cp-9", "text": "Bus left early", "at": _now}),
        ("rbalias",      "al-9", {"id": "al-9", "name": "Ramesh", "crewId": "d-9"}),
        ("itslookup",    "it-9", {"id": "it-9", "pnr": "TR1234", "seat": "A1", "at": _now}),
        ("rbaliasai",    "aa-9", {"id": "aa-9", "name": "Ramesh"}),
):
    _rev = S._upsert_record(_c, _st, _rid, _d, _now, _rev)
_c.commit()
_c.close()


def seen(actor):
    got = {}
    for r in S.pull(0, actor=actor).get("records", []):
        got[r["store"]] = got.get(r["store"], 0) + 1
    return got


_off = seen(OFFICE)
# Without these the leaderboard renders every heading and not one crew member, which
# is exactly how the bug looked on the floor: a working screen with nothing in it.
for _st in ("rbreviews", "rbassign", "rbreviewai", "rbcomplaints"):
    check("  %s reaches the office" % _st, _off.get(_st) == 1)
check("  and the name match, or no review traces to anybody", _off.get("rbalias") == 1)
# A desk reading crew performance has no business holding a passenger's journey.
check("  the passenger lookup store does NOT", not _off.get("itslookup"))
# This assertion used to be made of itslookup alone, which made it read as proof
# of something it never checked: the review record carries the same pnr, seat and
# fare, and those were arriving in full. A PNR with a date is enough to pull the
# booking up on our own portal, and a desk reading crew performance has no use for
# one -- so the record arrives with the journey taken out of it.
_rv = next((r["data"] for r in S.pull(0, actor=OFFICE).get("records", []) if r["id"] == "rv-9"), None)
check("  the office receives the review itself", bool(_rv))
if _rv:
    # `boardAt` is NOT in this list any more, and that is the point of the fix.
    # Every office figure -- "last N days", the scorecard, the trace -- is
    # computed from boarding time, so stripping it made all of them read zero.
    # A date is not a booking credential; the PNR, seat, fare and ticket id are,
    # and those still go. See DECISIONS.md section 18.
    #
    # CHANGED ON PURPOSE, and back (round 6b returned, point 1; the audit's
    # ORDER-CORRECTION.md). Round 6b changed this check to hold that the journey's
    # date GOES from the office, behind a server setting, on an order that said
    # the live server strips it. It does not: the live server has sent the office
    # `boardAt` since 4 and 5 Nov, and the old app's office home and Reviews are
    # worked out from it -- on round 6b's server they read "-- /5" and "Last 7
    # days 0", every row "--". So this holds what is live again, word for word as
    # round 6 had it. Whether the office should be sent the date at all is the
    # owner's question (DECISIONS.md section 18), not this check's.
    for _f in ("pnr", "tin", "seats", "fare", "amount"):
        check("    %s is stripped from it" % _f, not _rv.get(_f))
    check("    but the BOARDING TIME survives, or every office figure reads zero",
          bool(_rv.get("boardAt")))
    check("    but the stars survive", _rv.get("stars") == 1)
    check("    and what the passenger wrote", "rashly" in (_rv.get("comment") or ""))
    check("    and it is marked partial", _rv.get("_redacted") is True)
_rv_own = next((r["data"] for r in S.pull(0, actor=OWNER).get("records", []) if r["id"] == "rv-9"), None)
check("  the owner still sees the whole booking", bool(_rv_own and _rv_own.get("pnr") == "TR99881"))

_drv = seen(DRV)
for _st in ("rbreviews", "rbassign", "rbreviewai", "rbcomplaints", "itslookup"):
    check("  a driver's phone still receives no %s" % _st, not _drv.get(_st))

print("\nRESULT: " + ("ALL PASS" if not fails else "%d FAILED -> %s" % (len(fails), fails)))
sys.exit(1 if fails else 0)
