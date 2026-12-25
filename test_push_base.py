#!/usr/bin/env python3
"""An edit made on an old copy keeps the newer values of the fields it never touched.

The server-bugs report of 17 Dec, D2. A device pushes the whole record, and the server took every field of
it as sent, so a field somebody else had changed since the device's copy was put back to what the device
held: the supervisor closed a job card, a mechanic's phone that was offline synced a note, and the card was
open again (t_lost_update.py: status 'open', closedBy 'u-sup'). No clock is needed for this: the phone's
edit is newer than the close, and its copy of the card is not.

The contract as revised a third time on 19 Dec (v2-contract.md 4.7). A pushed record of jobcards, buses,
drivers, components or gatechecks, and since 22 Dec of breakdowns, vendors, purchases, fuel or def, may carry, beside store, id, data and updatedAt, `base` -- the server
stamp of the copy its change started from -- and `touched` -- every top-level field where the record sent
differs from that copy. On that pair, and onto a stored row that is not deleted, every field it does not
name is set to the stored row's, or removed where the stored row has none, BEFORE the guards; the guards
then judge that record, the merge runs, and the write is applied, never refused as stale: stamped above
the stored row and its own stamp when base is older than the row, just above the row when base is at the
row and its own stamp is not above it. The 18 Dec version named only the R fields, so every other field of
an old copy went in as the phone held it: a storekeeper's part issue made offline put back the
supervisor's reassignment made since (review of 18 Dec, R2-2). Refusing it, and leaving the phone to
re-apply what it named, lost a change to any other field (labour hours) and left a change that named
nothing refused on every Retry (the sync lane's probe of the first contract).

What must hold:
  - the auditor's case, with base and touched [notes]: the close stays and the note lands, whether the
    phone's stamp is newer or older than the close; (A) notes and labour hours 4 offline while the store
    adds a part request: all three land; (B) only labour hours offline while the supervisor closes: both
    land, nothing refused;
  - R2-2: the store's part issue on an old copy of a card moved to another mechanic since leaves the card
    with that mechanic, its former crew right, the part on it; the same for a card's bus, a bus's papers
    and broken odometer, and a crew record's status;
  - a field the phone names and no longer has stays removed, unless a domain rule brings the stored value
    back (the larger reading); a field outside the R list that the phone names keeps the phone's value;
  - the guards judge the record as it will be stored: who closed a card and who signed it off stay with the
    status it is stored with (review of 18 Dec, R2-4); a gate check released or sent to the office from an
    old copy is judged on the items it will be stored with (F3); a mechanic's note on an old copy of a
    card signed off since is judged as that note on the signed-off card, as on the latest copy; a
    supervisor's bus change on an old copy of a card signed off since is the owner's; a storekeeper's old
    copy of a card sent outside since does not change its outside fields, and naming one it does not send
    clears it, which is refused as a clearing is;
  - a go or a hold on a gate check is about the sending the office looked at (amendment of 22 Dec): refused, saying
    so, when the `sentAt` in the record as the phone sent it is not the stored one, and judged on the stored check,
    as any other change, when it is; without the pair, as on bc79b27;
  - two devices editing different fields from one base both land; the same field from both: the later
    push wins, whatever its stamp; a gate check's items are one field;
  - a breakdown, a supplier and a bill the same (22 Dec): the job card linked on one phone stays under the hours
    typed at the desk on a copy from before it; a supervisor's "paid" on a copy from before the owner corrected
    the bill lands beside the correction; a storekeeper changes nothing on a bill that is entered, and "paid"
    has a sentence of its own (owner, 22 Dec), on an old copy as on the latest;
  - a write on the latest copy, its own stamp older than the stored row: applied, stamped just above it;
    a field it changed and did not name is the stored row's;
  - a record with no base, with base but no valid touched, a delete, a write onto a deleted record, and a
    pair on any other store behave exactly as before (the same outcome as on bc79b27, the D2 bug and W1
    included);
  - a field a role never receives (v2_perms field redaction) cannot be removed by naming it;
  - base and touched are never stored in the record;
  - the stores v2/db.js keeps a base for (R_FIELDS) are the stores the server reads base and touched on;
  - the same through the /push route and the pull.

Drives push() against a throwaway SQLite file, and the last part a real server on loopback, on a port
the OS picks. PINs are made up for the run and never printed. test_pg_live.py runs the same on Postgres.

    /usr/bin/python3 test_push_base.py
"""
import json
import os
import re
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request

os.environ["DB_PATH"] = tempfile.mktemp(suffix=".db")
os.environ.pop("ENABLE_DEMO_SEED", None)
for _k in ("DATABASE_URL", "TURSO_URL", "TURSO_DATABASE_URL"):
    os.environ.pop(_k, None)
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import sync_server as S  # noqa: E402

FAILS = []
OWNER = {"id": "u-own", "role": "owner"}
SUP = {"id": "u-sup", "role": "supervisor"}
STORE = {"id": "u-st", "role": "store"}
MECH = {"id": "u-m1", "role": "mechanic"}
CM = {"id": "u-cm", "role": "crewmanager"}


def check(label, cond, detail=""):
    print("  %s  %s" % ("ok " if cond else "FAIL", label))
    if not cond:
        if detail:
            print("        " + detail)
        FAILS.append(label)


def stamp():
    """A device's clock at the moment it saves: the server's own, a little later each time."""
    time.sleep(0.003)
    return S.now_ms()


def push(actor, store, data, upd, **pair):
    """One record, as a phone sends it: the whole record, and `base`/`touched` beside it when given."""
    r = {"store": store, "id": data["id"], "data": json.loads(json.dumps(data)), "updatedAt": upd}
    r.update(pair)
    return S.push([r], actor)


def row(store, rid):
    """(data, the stamp the server keeps the row under), or (None, None)."""
    c = S.db()
    try:
        got = c.execute("SELECT data, updatedAt FROM records WHERE store=? AND id=?", (store, rid)).fetchone()
    finally:
        c.close()
    return (json.loads(got[0]), got[1]) if got else (None, None)


def landed(r):
    return r["applied"] == 1 and not r["refused"]


def reasons(r):
    return [x.get("reason") for x in r["refused"]]


def changed(copy, sent):
    """`touched` as the phone works it out: every top-level field where what it sends differs from its copy."""
    gone = object()
    return sorted(k for k in set(copy) | set(sent)
                  if k not in S._META and copy.get(k, gone) != sent.get(k, gone))


def card(rid, **kw):
    """A job card as the phones hold it: whole, with the photos a close needs."""
    d = {"id": rid, "busId": "b1", "problem": "AC not cooling", "priority": "normal", "status": "open",
         "remark": "", "notes": "", "assignees": [{"userId": MECH["id"]}], "labourHours": 0,
         "partRequests": [], "beforePhotos": ["/uploads/b.jpg"], "afterPhotos": ["/uploads/a.jpg"]}
    d.update(kw)
    return d


def opened(rid, **kw):
    """The owner opens a card; returns the stored copy and its stamp -- every phone's copy and base."""
    r = push(OWNER, "jobcards", card(rid, **kw), stamp())
    assert landed(r), r
    return row("jobcards", rid)


def closed(rid, copy, base):
    """The supervisor, holding the latest copy, closes the card."""
    r = push(SUP, "jobcards", dict(copy, status="done"), stamp(), base=base, touched=["status"])
    assert landed(r), r
    return row("jobcards", rid)


S.bootstrap()

print("The auditor's case: the supervisor closes, a mechanic's offline note syncs (t_lost_update.py)")
for newer in (True, False):
    rid = "jc-7-new" if newer else "jc-7-old"
    copy, base = opened(rid)
    edited = None if newer else stamp()          # an edit made before the close reached the server
    _, closed_at = closed(rid, copy, base)
    edited = edited or stamp()
    r = push(MECH, "jobcards", dict(copy, notes="compressor clutch replaced"), edited,
             base=base, touched=["notes"])
    got, at = row("jobcards", rid)
    how = "newer" if newer else "older"
    check("the phone's stamp %s than the close: the push lands, nothing refused" % how, landed(r), str(r))
    check("  ...the close stays: status done, closed by the supervisor",
          got["status"] == "done" and got.get("closedBy") == SUP["id"], str(got))
    check("  ...and the note lands", got.get("notes") == "compressor clutch replaced", str(got))
    check("  ...stamped above the stored row and above the phone's edit, so the phone pulls the merged copy",
          at > closed_at and at > edited and got.get("updatedAt") == at,
          "stored %s, close %s, edit %s, data %s" % (at, closed_at, edited, got.get("updatedAt")))

print("\n(A) Notes and labour hours offline, while the store adds a part request")
copy, base = opened("jc-a")
r = push(STORE, "jobcards", dict(copy, partRequests=[{"id": "pr-1", "partId": "p-1", "qty": 1}]), stamp(),
         base=base, touched=["partRequests"])
check("the store's request lands", landed(r), str(r))
r = push(MECH, "jobcards", dict(copy, notes="needs a new belt", labourHours=4), stamp(),
         base=base, touched=["labourHours", "notes"])
got, _ = row("jobcards", "jc-a")
check("the mechanic's push lands, nothing refused", landed(r), str(r))
check("  ...the note, the hours and the part request all stand",
      got.get("notes") == "needs a new belt" and got.get("labourHours") == 4
      and [p.get("id") for p in got.get("partRequests") or []] == ["pr-1"], str(got))

print("\n(B) Only labour hours offline, while the supervisor closes")
for newer in (True, False):
    rid = "jc-b-new" if newer else "jc-b-old"
    copy, base = opened(rid)
    edited = None if newer else stamp()
    closed(rid, copy, base)
    r = push(MECH, "jobcards", dict(copy, labourHours=4), edited or stamp(), base=base, touched=["labourHours"])
    got, _ = row("jobcards", rid)
    check("the phone's stamp %s than the close: nothing refused, applied" % ("newer" if newer else "older"),
          landed(r), str(r))
    check("  ...both land: done, closed by the supervisor, 4 hours",
          got["status"] == "done" and got.get("closedBy") == SUP["id"] and got.get("labourHours") == 4, str(got))

print("\nR2-2. A field outside the R list keeps its newer value too (review of 18 Dec, R2-2)")
# The reviewer's scenario B (p_d2_nonr.py): the store issues a part offline on its copy of a card, the supervisor
# moves the card to another mechanic meanwhile, and the store's phone syncs. With touched naming R fields only,
# the store's copy put the old crew back, and the card's former crew then named the new mechanic, whose phone
# dropped it.
copy, base = opened("jc-move", remark="r0", assignedTo=MECH["id"])
issued = dict(copy, partsUsed=[{"partId": "p-x", "qty": 1}])                 # the store, offline
to_m2 = dict(copy, assignees=[{"userId": "u-m2"}], assignedTo="u-m2", remark="moved to Imran", priority="high")
assert landed(push(SUP, "jobcards", to_m2, stamp(), base=base, touched=changed(copy, to_m2)))
r = push(STORE, "jobcards", issued, stamp(), base=base, touched=changed(copy, issued))
got, _ = row("jobcards", "jc-move")
check("the store's part issue on its copy of a card moved to another mechanic since: lands, nothing refused",
      landed(r), str(r))
check("  ...the card stays with the mechanic it was moved to, as the supervisor left it",
      got.get("assignees") == [{"userId": "u-m2"}] and got.get("assignedTo") == "u-m2"
      and got.get("remark") == "moved to Imran" and got.get("priority") == "high", str(got))
check("  ...its former crew is the mechanic it was taken from, so their phone is told, and the new one's keeps it",
      got.get("prevAssignees") == [MECH["id"]]
      and S.v2_perms.member_row_ok("jobcards", {"id": "u-m2", "role": "mechanic"}, got), str(got))
check("  ...and the part is on it, written as the store's", [p.get("partId") for p in got.get("partsUsed") or []]
      == ["p-x"] and got.get("_by") == STORE["id"] and got.get("_byRole") == "store", str(got))
copy, base = opened("jc-bus")
assert landed(push(SUP, "jobcards", dict(copy, busId="b2"), stamp(), base=base, touched=["busId"]))
r = push(MECH, "jobcards", dict(copy, notes="belt replaced"), stamp(), base=base, touched=["notes"])
got, _ = row("jobcards", "jc-bus")
check("a mechanic's note on a copy of a card moved to another bus since: lands, and the card stays on that bus",
      landed(r) and got.get("busId") == "b2" and got.get("notes") == "belt replaced", "%s %s" % (r, got))
assert landed(push(OWNER, "buses", {"id": "b-doc", "regNo": "RJ14 PA 7", "company": "Volvo", "odoBroken": False,
                                    "docs": [{"type": "insurance", "number": "P-1", "expiry": "2026-12-31"}]},
                   stamp()))
copy, base = row("buses", "b-doc")
renewed = dict(copy, docs=[{"type": "insurance", "number": "P-1", "expiry": "2027-12-31"}], odoBroken=True)
assert landed(push(OWNER, "buses", renewed, stamp(), base=base, touched=changed(copy, renewed)))
r = push(SUP, "buses", dict(copy, company="Eicher"), stamp(), base=base, touched=["company"])
got, _ = row("buses", "b-doc")
check("a supervisor's company on a copy of a bus whose paper was renewed and odometer marked broken since: lands",
      landed(r) and got.get("company") == "Eicher", "%s %s" % (r, got))
check("  ...the paper keeps its new expiry, and the odometer stays marked broken",
      [d.get("expiry") for d in got.get("docs") or []] == ["2027-12-31"] and got.get("odoBroken") is True, str(got))
print("\nTwo people put two different papers of one bus right (`papers` beside the pair, contract 4.7)")


def paper(kind, number, expiry, **more):
    return dict({"type": kind, "number": number, "expiry": expiry}, **more)


def papers_of(rid):
    return {(d.get("type"), d.get("number")): d for d in (row("buses", rid)[0] or {}).get("docs") or []}


def bus_with(rid, *docs):
    """The owner writes a bus with these papers; returns the stored copy and its stamp, both phones' copy and base."""
    assert landed(push(OWNER, "buses", {"id": rid, "regNo": "RJ14 PA 9", "docs": list(docs)}, stamp()))
    return row("buses", rid)


INS, FIT, PER = ("Insurance", "P-1"), ("Fitness", "F-1"), ("Permit", "R-1")
FIRST = (paper(*INS, 1), paper(*FIT, 1), paper(*PER, 1))
copy, base = bus_with("b-two", *FIRST)
fit = dict(copy, docs=[paper(*INS, 1), paper(*FIT, 2), paper(*PER, 1)])
assert landed(push(SUP, "buses", fit, stamp(), base=base, touched=["docs"], papers=[list(FIT)]))
ins = dict(copy, docs=[paper(*INS, 5), paper(*FIT, 1), paper(*PER, 1), paper("PUC", "U-1", 9)])
r = push(OWNER, "buses", ins, stamp(), base=base, touched=["docs"], papers=[list(INS), ["PUC", "U-1"]])
got = papers_of("b-two")
check("an insurance day put right on a copy from before the desk corrected the fitness day: lands, with the paper added",
      landed(r) and got[INS]["expiry"] == 5 and got[("PUC", "U-1")]["expiry"] == 9, "%s %s" % (r, got))
check("  ...and the fitness day keeps the desk's correction", got[FIT]["expiry"] == 2, str(got))
check("  ...with nothing of what the push said beside it in the record", not ({"papers", "base", "touched"} & set(row("buses", "b-two")[0])))
copy, base = bus_with("b-gone", *FIRST)
gone = dict(copy, docs=[paper(*INS, 1), paper(*FIT, 1), paper(*PER, 1, ver=1, removedAt=7, removedBy="u-sup")])
assert landed(push(SUP, "buses", gone, stamp(), base=base, touched=["docs"], papers=[list(PER)]))
r = push(OWNER, "buses", dict(copy, docs=[paper(*INS, 5), paper(*FIT, 1), paper(*PER, 1)]), stamp(), base=base, touched=["docs"], papers=[list(INS)])
got = papers_of("b-gone")
check("a paper taken off since stays off behind a push that names another one",
      landed(r) and got[INS]["expiry"] == 5 and got[PER].get("removedAt") == 7 and got[PER].get("ver") == 1, "%s %s" % (r, got))
copy, base = bus_with("b-same", *FIRST)
assert landed(push(SUP, "buses", dict(copy, docs=[paper(*INS, 2), paper(*FIT, 1), paper(*PER, 1)]), stamp(), base=base,
                   touched=["docs"], papers=[list(INS)]))
r = push(OWNER, "buses", dict(copy, docs=[paper(*INS, 5), paper(*FIT, 1), paper(*PER, 1)]), stamp(), base=base, touched=["docs"], papers=[list(INS)])
check("the same paper by both: the later push wins, as for any field",
      landed(r) and papers_of("b-same")[INS]["expiry"] == 5, "%s %s" % (r, papers_of("b-same")))
for what, said in (("says nothing of its papers, as the version before this one", {}),
                   ("says it in a way no phone of ours does", {"papers": "P-1"}), ("...or one of them so", {"papers": [list(INS), "F-1"]})):
    copy, base = bus_with("b-old", *FIRST)
    assert landed(push(SUP, "buses", dict(copy, docs=[paper(*INS, 1), paper(*FIT, 2), paper(*PER, 1)]), stamp(), base=base,
                       touched=["docs"], papers=[list(FIT)]))
    r = push(OWNER, "buses", dict(copy, docs=[paper(*INS, 5), paper(*FIT, 1), paper(*PER, 1)]), stamp(), base=base, touched=["docs"], **said)
    got = papers_of("b-old")
    check("a phone that %s: taken whole, as before" % what, landed(r) and got[INS]["expiry"] == 5 and got[FIT]["expiry"] == 1, "%s %s" % (r, got))
twin = (paper("Permit", "", 1), paper("Permit", "", 2), paper(*INS, 1))
copy, base = bus_with("b-twin", *twin)
r = push(OWNER, "buses", dict(copy, docs=[paper("Permit", "", 1), paper("Permit", "", 2), paper(*INS, 5)]), stamp(), base=base, touched=["docs"], papers=[list(INS)])
docs = (row("buses", "b-twin")[0] or {}).get("docs")
check("two papers with no number between them, neither named: both stay, each with its own day",
      landed(r) and [d["expiry"] for d in docs if d["type"] == "Permit"] == [1, 2] and [d["expiry"] for d in docs if d["type"] == "Insurance"] == [5], str(docs))
r = push(OWNER, "buses", dict(copy, docs=[paper(*INS, 6)]), stamp(), base=base, touched=["docs"], papers=[list(INS)])
docs = (row("buses", "b-twin")[0] or {}).get("docs")
check("a paper left out of the list and not named is still there, as before", landed(r) and len(docs) == 3
      and [d["expiry"] for d in docs if d["type"] == "Insurance"] == [6], str(docs))

print("\nTwo people put two different papers of one driver right: the same, and his papers are a map by kind")


def crew_with(rid, **docs):
    assert landed(push(OWNER, "drivers", {"id": rid, "name": "Papers", "phone": "9000000013", "docs": docs}, stamp()))
    return row("drivers", rid)


LIC, POL, MED = {"number": "DL-1", "expiry": 1}, {"number": "PV-1", "expiry": 1}, {"expiry": 1}
copy, base = crew_with("d-two", license=LIC, police=POL, medical=MED)
assert landed(push(SUP, "drivers", dict(copy, docs={"license": dict(LIC, expiry=2), "police": POL, "medical": MED}), stamp(),
                   base=base, touched=["docs"], papers=[["license", None]]))
r = push(CM, "drivers", dict(copy, docs={"license": LIC, "police": dict(POL, expiry=5), "medical": MED, "aadhaar": {"number": "1"}}),
         stamp(), base=base, touched=["docs"], papers=[["police", None], ["aadhaar", None]])
got = (row("drivers", "d-two")[0] or {}).get("docs") or {}
check("a police check put right on a copy from before the desk corrected the licence day: lands, with the paper added",
      landed(r) and got.get("police", {}).get("expiry") == 5 and got.get("aadhaar") == {"number": "1"}, "%s %s" % (r, got))
check("  ...and the licence keeps the desk's day, the medical its own", got.get("license", {}).get("expiry") == 2 and got.get("medical") == MED, str(got))
check("  ...with nothing of what the push said beside it in the record", not ({"papers", "base", "touched"} & set(row("drivers", "d-two")[0])))
r = push(OWNER, "drivers", dict(copy, docs={"license": dict(LIC, expiry=7), "police": POL}), stamp(), base=base, touched=["docs"], papers=[["license", None]])
got = (row("drivers", "d-two")[0] or {}).get("docs") or {}
check("the same paper by both: the later push wins, and one left out of the map is still there",
      landed(r) and got["license"]["expiry"] == 7 and got["police"]["expiry"] == 5 and got.get("medical") == MED, "%s %s" % (r, got))
r = push(OWNER, "drivers", dict(copy, docs={"license": LIC, "police": dict(POL, expiry=6)}), stamp(), base=base, touched=["docs"])
got = (row("drivers", "d-two")[0] or {}).get("docs") or {}
check("a phone from before this, which does not say which papers: taken whole, as before",
      landed(r) and got["license"]["expiry"] == 1 and got["police"]["expiry"] == 6, "%s %s" % (r, got))
r = push(OWNER, "drivers", dict(copy, docs=None), stamp(), base=base, touched=["docs"], papers=[["license", None]])
got = (row("drivers", "d-two")[0] or {}).get("docs")
check("  ...and one that empties them, as no phone of ours does, takes nothing off", isinstance(got, dict) and got["license"]["expiry"] == 1, "%s %s" % (r, got))

assert landed(push(OWNER, "drivers", {"id": "d-back", "name": "Mohan", "phone": "9000000011", "status": "left",
                                      "leftAt": stamp(), "leftReason": "Resigned"}, stamp()))
copy, base = row("drivers", "d-back")                     # a crew manager's copy, from while Mohan was away
back = dict(copy, status="active", leftAt=None, leftReason="", rejoinedAt=stamp())
assert landed(push(SUP, "drivers", back, stamp(), base=base, touched=changed(copy, back)))
r = push(CM, "drivers", dict(copy, phone="9000000012"), stamp(), base=base, touched=["phone"])
got, _ = row("drivers", "d-back")
check("a crew manager's phone number on a copy from before its person was brought back: lands, and they stay back",
      landed(r) and got.get("phone") == "9000000012" and got.get("status") == "active"
      and got.get("rejoinedAt") == back["rejoinedAt"], "%s %s" % (r, got))

print("\nA field the phone names and no longer sends stays removed, unless a rule keeps it")
t0 = stamp()
assert landed(push(OWNER, "buses", {"id": "b-odo", "regNo": "RJ14 PA 8", "company": "Volvo", "odometer": 50000,
                                    "odoBroken": True, "odoBrokenAt": t0}, stamp()))
copy, base = row("buses", "b-odo")
assert landed(push(OWNER, "buses", dict(copy, company="Eicher", odometer=50500), stamp(), base=base,
                   touched=["company", "odometer"]))
mended = dict({k: v for k, v in copy.items() if k not in ("odoBrokenAt", "odometer")}, odoBroken=False)
r = push(SUP, "buses", mended, stamp(), base=base, touched=changed(copy, mended))
got, _ = row("buses", "b-odo")
check("a supervisor marks the odometer mended on an old copy, taking away when it broke: it stays away",
      landed(r) and got.get("odoBroken") is False and "odoBrokenAt" not in got and got.get("company") == "Eicher",
      "%s %s" % (r, got))
check("  ...and the reading it names and does not send is the stored one, as the larger reading always is",
      got.get("odometer") == 50500, str(got))
copy, base = opened("jc-pr", partRequests=[{"id": "pr-k", "partId": "p-k", "qty": 1}])
bare = {k: v for k, v in copy.items() if k != "partRequests"}
r = push(MECH, "jobcards", dict(bare, notes="waiting for the part"), stamp(), base=base,
         touched=["notes", "partRequests"])
got, _ = row("jobcards", "jc-pr")
check("a card's part requests named and not sent: kept, as a list a rule unions always is",
      landed(r) and [p.get("id") for p in got.get("partRequests") or []] == ["pr-k"], str(got))
copy, base = opened("jc-photos")
bare = {k: v for k, v in copy.items() if k not in ("beforePhotos", "afterPhotos")}
r = push(SUP, "jobcards", dict(bare, status="done"), stamp(), base=base,
         touched=["afterPhotos", "beforePhotos", "status"])
got, _ = row("jobcards", "jc-photos")
check("a close naming the photo lists it does not send: closed, on the stored photos, which the union keeps",
      landed(r) and got.get("status") == "done" and got.get("beforePhotos") == ["/uploads/b.jpg"]
      and got.get("afterPhotos") == ["/uploads/a.jpg"], "%s %s" % (r, got))
copy, base = opened("jc-two-bus")
assert landed(push(OWNER, "jobcards", dict(copy, busId="b2"), stamp(), base=base, touched=["busId"]))
r = push(SUP, "jobcards", dict(copy, busId="b3"), stamp(), base=base, touched=["busId"])
check("a field outside the R list that both changed: the phone that names it, arriving later, keeps its value",
      landed(r) and row("jobcards", "jc-two-bus")[0].get("busId") == "b3", str(r))

print("\nWho closed a card and who signed it off stay with the status it is stored with (review of 18 Dec, R2-4)")


def moved(actor, rid, status):
    """`actor`, holding the latest copy, moves the card to `status`; returns the stored copy and its stamp."""
    copy, base = row("jobcards", rid)
    r = push(actor, "jobcards", dict(copy, status=status), stamp(), base=base, touched=["status"])
    assert landed(r), r
    return row("jobcards", rid)


for newer in (True, False):
    rid = "jc-sign-new" if newer else "jc-sign-old"
    opened(rid)
    desk, base = moved(OWNER, rid, "done")       # the owner closes it, and the supervisor's desk has this copy
    edited = None if newer else stamp()          # the desk's remark, made before the sign-off reached the server
    signed, _ = moved(SUP, rid, "verified")      # the supervisor signs it off from their phone
    r = push(SUP, "jobcards", dict(desk, remark="desk note"), edited or stamp(), base=base, touched=["remark"])
    got, _ = row("jobcards", rid)
    check("a desk's remark on the closed copy, stamped %s than the sign-off: lands" % ("newer" if newer else "older"),
          landed(r), str(r))
    check("  ...signed off still, closed by the owner who closed it and signed off by the supervisor",
          got["status"] == "verified" and got.get("closedBy") == OWNER["id"] and got.get("verifiedBy") == SUP["id"],
          str(got))
    check("  ...at the times they did it, and with the remark",
          got.get("closedAt") == desk.get("closedAt") and got.get("verifiedAt") == signed.get("verifiedAt")
          and got.get("remark") == "desk note", "closed %s, signed %s, stored %s" % (desk, signed, got))
# The desk's copy from before both: the card open on it, closed by the supervisor's phone and signed off by the
# owner since. A supervisor may re-open a signed-off card, so the phone's "open" judged as sent would be one.
for newer in (True, False):
    rid = "jc-sign-desk-new" if newer else "jc-sign-desk-old"
    desk, base = opened(rid)
    edited = None if newer else stamp()
    done, _ = moved(SUP, rid, "done")
    signed, _ = moved(OWNER, rid, "verified")
    r = push(SUP, "jobcards", dict(desk, remark="desk note"), edited or stamp(), base=base, touched=["remark"])
    got, _ = row("jobcards", rid)
    check("a desk's remark on the open copy of a card closed and signed off since, stamped %s than both: lands, "
          "the card closed and signed off as it was" % ("newer" if newer else "older"),
          landed(r) and got.get("remark") == "desk note" and all(
              got.get(k) == signed.get(k) for k in ("status", "closedBy", "closedAt", "verifiedBy", "verifiedAt")),
          "%s %s" % (r, got))
copy, base = opened("jc-sign-open", closedAt=None, closedBy=None, verifiedBy=None, verifiedAt=None)
done, _ = moved(SUP, "jc-sign-open", "done")
r = push(STORE, "jobcards", dict(copy, partRequests=[{"id": "pr-9", "partId": "p-9", "qty": 1}]), stamp(),
         base=base, touched=["partRequests"])
got, _ = row("jobcards", "jc-sign-open")
check("the store's part request on the open copy (a new card's empty sign-off, as v2 makes it) of a card "
      "closed since: lands", landed(r), str(r))
check("  ...closed as it was: by the supervisor, at the time they closed it",
      got["status"] == "done" and got.get("closedBy") == SUP["id"] and bool(done.get("closedAt"))
      and got.get("closedAt") == done.get("closedAt"), "closed %s, stored %s" % (done, got))
opened("jc-sign-back")
moved(SUP, "jc-sign-back", "done")
desk, base = moved(OWNER, "jc-sign-back", "verified")    # the supervisor's desk has the signed-off copy
back, _ = moved(OWNER, "jc-sign-back", "done")           # the owner sends it back for rework
r = push(SUP, "jobcards", dict(desk, remark="desk note"), stamp(), base=base, touched=["remark"])
got, _ = row("jobcards", "jc-sign-back")
check("a desk's remark on the signed-off copy of a card sent back since: lands", landed(r), str(r))
check("  ...sent back still, its sign-off as the owner left it, not stamped again by the desk's copy",
      got["status"] == "done" and got.get("verifiedBy") == back.get("verifiedBy")
      and got.get("verifiedAt") == back.get("verifiedAt") and got.get("closedBy") == back.get("closedBy"),
      "sent back %s, stored %s" % (back, got))
# A card signed off with no close on record (the oldest v1 cards): the desk's copy does not make one up.
def legacy(rid):
    """A card signed off with no close on record; returns the copy from before the sign-off and its stamp."""
    copy, base = opened(rid)
    old = {k: v for k, v in copy.items() if k not in ("closedBy", "closedAt")}
    c = S.db()
    c.execute("UPDATE records SET data=?, updatedAt=? WHERE store='jobcards' AND id=?",
              (json.dumps(dict(old, status="verified", verifiedBy=OWNER["id"], verifiedAt=base + 4,
                               updatedAt=base + 5)), base + 5, rid))
    c.commit()
    c.close()
    return copy, base


copy, base = legacy("jc-sign-legacy")
r = push(SUP, "jobcards", dict(copy, status="done", remark="desk note"), stamp(), base=base, touched=["remark"])
got, _ = row("jobcards", "jc-sign-legacy")
# The same remark sent on the latest copy of such a card. The guard writes `closedBy` on every write that does
# not close a card, the stored row's and else the body's: null on both.
_, lbase = legacy("jc-sign-legacy-l")
latest, at = row("jobcards", "jc-sign-legacy-l")
r2 = push(SUP, "jobcards", dict(latest, remark="desk note"), stamp(), base=at, touched=["remark"])
latest, _ = row("jobcards", "jc-sign-legacy-l")
check("a desk's remark on a closed copy of a card signed off with no close on record: lands, and names no closer",
      landed(r) and got["status"] == "verified" and got.get("closedBy") is None and "closedAt" not in got
      and got.get("verifiedBy") == OWNER["id"] and got.get("verifiedAt") == base + 4, str(got))
check("  ...as the same remark on the latest copy leaves such a card",
      landed(r2) and latest.get("verifiedAt") == lbase + 4 and all(
          got.get(k, "-") == latest.get(k, "-") for k in ("status", "closedBy", "closedAt", "verifiedBy", "remark")),
      "old copy %s, latest %s" % (got, latest))
copy, base = opened("jc-sign-named")
assert landed(push(OWNER, "jobcards", dict(copy, remark="owner's remark"), stamp(), base=base, touched=["remark"]))
before = stamp()
r = push(SUP, "jobcards", dict(copy, status="done"), stamp(), base=base, touched=["status"])
got, _ = row("jobcards", "jc-sign-named")
check("a close made on an old copy, the status named: lands, closed by the one who closed it, then",
      landed(r) and got["status"] == "done" and got.get("closedBy") == SUP["id"]
      and (got.get("closedAt") or 0) >= before and got.get("remark") == "owner's remark", str(got))

print("\nTwo devices, one base")
copy, base = opened("jc-c")
r1 = push(SUP, "jobcards", dict(copy, remark="check the belt"), stamp(), base=base, touched=["remark"])
r2 = push(MECH, "jobcards", dict(copy, notes="belt replaced"), stamp(), base=base, touched=["notes"])
got, _ = row("jobcards", "jc-c")
check("different R fields: both land", landed(r1) and landed(r2)
      and got.get("remark") == "check the belt" and got.get("notes") == "belt replaced", str(got))
for newer in (True, False):
    rid = "jc-d-new" if newer else "jc-d-old"
    copy, base = opened(rid)
    second = None if newer else stamp()          # made first, sent second
    r1 = push(OWNER, "jobcards", dict(copy, remark="first"), stamp(), base=base, touched=["remark"])
    sent_at = second or stamp()
    r2 = push(SUP, "jobcards", dict(copy, remark="second"), sent_at, base=base, touched=["remark"])
    got, at = row("jobcards", rid)
    check("the same R field, the later push's stamp %s: the later push wins" % ("newer" if newer else "older"),
          landed(r1) and landed(r2) and got.get("remark") == "second", "%s %s %s" % (r1, r2, got))
    # Nothing was put back here, the remark being the one field changed since, and an edit on an old copy
    # is still stamped above its own stamp, so its phone takes the stored record back (contract 4.7).
    check("  ...stamped above the phone's own stamp, as every edit on an old copy is",
          at > sent_at and got.get("updatedAt") == at, "stored at %s, sent at %s" % (at, sent_at))

print("\nThe office's papers: a breakdown, a supplier, a bill, a fill (22 Dec)")
WORK = {
    "breakdowns": ({"busId": "b1", "system": "engine", "description": "Fan belt", "jobId": None, "downtimeHours": None},
                   (SUP, {"jobId": "jc-77"}), (OWNER, {"downtimeHours": 5}),
                   "the job card linked on one phone, the hours off the road typed on another"),
    "vendors": ({"name": "Sharma Auto Spares", "phone": "9829012345", "gstin": "", "notes": ""},
                (SUP, {"phone": "9829054321"}), (STORE, {"gstin": "08ABCDE1234F1Z5"}),
                "the supplier's phone corrected on one, its GSTIN on another"),
    "purchases": ({"supplier": "Sharma Auto Spares", "billNo": "SA-7", "amount": 4800, "billPhoto": "/uploads/a.jpg",
                   "paymentStatus": "pending", "paidAt": None, "paidBy": None},
                  (OWNER, {"amount": 4700}), (SUP, {"paymentStatus": "paid", "paidAt": 1, "paidBy": SUP["id"]}),
                  "the amount corrected by the owner, the bill marked paid by a supervisor on the copy from before"),
    "fuel": ({"busId": "b1", "at": 1000, "loggedAt": 2000, "by": STORE["id"], "litres": 375, "cost": 35562,
              "odometer": 239965, "full": True}, (CM, {"at": 500}), (SUP, {"litres": 357, "cost": 33900}),
             "a diesel fill's day put right by one, its litres and rupees by another"),
    "def": ({"busId": "b1", "at": 1000, "loggedAt": 2000, "by": STORE["id"], "litres": 20, "cost": 1100, "odometer": 0},
            (CM, {"litres": 21}), (OWNER, {"cost": 1155}), "an AdBlue fill's litres by one, its rupees by another"),
}
for store, (first, one, two, what) in WORK.items():
    for newer in (True, False):
        rid = "%s-%s" % (store, "new" if newer else "old")
        # A name of its own: two new suppliers of one name are one (test_small_rules.py, R6b).
        assert landed(push(OWNER, store, dict(first, id=rid, **({"name": rid} if store == "vendors" else {})), stamp())), store
        copy, base = row(store, rid)
        made = None if newer else stamp()
        r1 = push(one[0], store, dict(copy, **one[1]), stamp(), base=base, touched=sorted(one[1]))
        r2 = push(two[0], store, dict(copy, **two[1]), made or stamp(), base=base, touched=sorted(two[1]))
        got, _ = row(store, rid)
        want = dict(one[1], **two[1])
        check("%s, stamped %s than the first: both land" % (what, "later" if newer else "earlier"),
              landed(r1) and landed(r2) and {k: got.get(k) for k in want} == want, "%s %s %s" % (r1, r2, got))
copy, base = row("purchases", "purchases-new")
r = push(STORE, "purchases", dict(copy, amount=1), stamp(), base=base, touched=["amount"])
check("the storekeeper naming the amount is refused, on the latest copy as before",
      reasons(r) == ["a bill cannot be changed after it is entered"]
      and row("purchases", "purchases-new")[0]["amount"] == 4700, str(r))
r = push(STORE, "purchases", dict(copy, amount=1), stamp(), base=base - 1, touched=["amount", "paymentStatus"])
check("  ...and on an old one", reasons(r) == ["a bill cannot be changed after it is entered"]
      and row("purchases", "purchases-new")[0]["amount"] == 4700, str(r))
rid, first = "purchases-st", WORK["purchases"][0]
assert landed(push(STORE, "purchases", dict(first, id=rid), stamp()))
copy, base = row("purchases", rid)
assert landed(push(OWNER, "purchases", dict(copy, amount=4700), stamp(), base=base, touched=["amount"]))
r = push(STORE, "purchases", dict(copy, paymentStatus="paid", paidAt=1, paidBy=STORE["id"]), stamp(), base=base,
         touched=["paymentStatus", "paidAt", "paidBy"])
check("  ...and their \"paid\" from an old copy is refused for what it is, not as a change of the amount",
      reasons(r) == ["only the owner or a supervisor marks a bill as paid"]
      and row("purchases", rid)[0]["paymentStatus"] == "pending", str(r))

print("\nEvery field of every store is put back unless named")
S.push([{"store": "drivers", "id": "d-1", "updatedAt": stamp(),
         "data": {"id": "d-1", "name": "Ramlal", "busId": "b1", "driverSlot": 1, "status": "active"}}], OWNER)
STORES = {"buses": {"id": "b-r", "regNo": "RJ14 PA 1", "company": "Volvo", "model": "9400",
                    "chassis": "CH-1", "engine": "EN-1", "extra": "first"},
          "drivers": {"id": "d-r", "name": "Shyam", "busId": "b1", "driverSlot": 2, "extra": "first"},
          "components": {"id": "c-r", "name": "Alternator", "state": "fitted", "extra": "first"},
          "jobcards": card("jc-r", priority="high", remark="r", notes="n", extra="first"),
          "breakdowns": {"id": "bd-r", "busId": "b1", "system": "ac", "description": "d", "extra": "first"},
          "vendors": {"id": "v-r", "name": "Sharma", "phone": "1", "extra": "first"},
          "purchases": {"id": "pu-r", "supplier": "Sharma", "amount": 10, "extra": "first"},
          "fuel": {"id": "f-r", "busId": "b1", "at": 5, "litres": 10, "pump": "P", "extra": "first"},
          "def": {"id": "df-r", "busId": "b1", "at": 5, "litres": 10, "extra": "first"}}
for store, first in STORES.items():
    # the R fields, and one outside them; where the contract names none, what the record holds
    fields = list(S._MERGE_REFUSE.get(store) or sorted(set(first) - {"id", "extra"})) + ["extra"]
    assert landed(push(OWNER, store, first, stamp())), store
    copy, base = row(store, first["id"])
    theirs = dict(copy, **{f: "theirs-" + f for f in fields})
    assert landed(push(OWNER, store, theirs, stamp(), base=base, touched=fields)), store
    _, now_at = row(store, first["id"])
    mine = dict(copy, **{f: "mine-" + f for f in fields})
    r = push(SUP, store, mine, stamp(), base=base, touched=[])
    got, _ = row(store, first["id"])
    check("%-10s none named: every field is the stored row's (%s)" % (store, ", ".join(fields)),
          landed(r) and all(got.get(f) == "theirs-" + f for f in fields), "%s %s" % (r, got))
    r = push(SUP, store, mine, stamp(), base=now_at, touched=fields[:1] + ["labourHours", "no-such-field"])
    got, _ = row(store, first["id"])
    check("%-10s the one named keeps the device's value; a name the record does not have changes nothing" % store,
          landed(r) and got.get(fields[0]) == "mine-" + fields[0] and "no-such-field" not in got
          and all(got.get(f) == "theirs-" + f for f in fields[1:]), "%s %s" % (r, got))
# A field the stored row does not have is removed, not left as the device sent it.
copy, base = opened("jc-gone")
for f in ("remark", "notes"):
    copy.pop(f, None)
c = S.db()
c.execute("UPDATE records SET data=?, updatedAt=? WHERE store='jobcards' AND id='jc-gone'",
          (json.dumps(dict(copy, updatedAt=base + 5)), base + 5))
c.commit()
c.close()
r = push(MECH, "jobcards", card("jc-gone", remark="stale remark", notes="my note"), stamp(),
         base=base, touched=["notes"])
got, _ = row("jobcards", "jc-gone")
check("an R field the stored row does not have is left out, the named one kept",
      landed(r) and "remark" not in got and got.get("notes") == "my note", str(got))

print("\nA gate check's items are one field")
t0 = stamp()
GC = {"id": "gc-1", "busId": "b1", "driverId": "d-1", "status": "open", "startedAt": t0,
      "items": {"ac": {"ok": False, "note": "not cold"}}}
check("a supervisor starts a gate round", landed(push(SUP, "gatechecks", GC, t0)))
copy, base = row("gatechecks", "gc-1")
fixed = dict(copy, items={"ac": {"ok": True, "photo": "/uploads/ac.jpg"}})
check("their phone re-checks the AC",
      landed(push(SUP, "gatechecks", fixed, stamp(), base=base, touched=["items"])))
r = push(SUP, "gatechecks", dict(copy, serviceId="svc-9"), stamp(), base=base, touched=["serviceId"])
got, _ = row("gatechecks", "gc-1")
check("their desk, on the old copy, sets the service: it lands", landed(r) and got.get("serviceId") == "svc-9",
      str(r))
check("  ...and the items are the stored ones: the re-check is not undone",
      (got.get("items") or {}).get("ac", {}).get("ok") is True, str(got.get("items")))
r = push(SUP, "gatechecks", dict(copy, items={"blankets": {"ok": True, "photo": "/uploads/bl.jpg"}}), stamp(),
         base=base, touched=["items"])
got, _ = row("gatechecks", "gc-1")
check("named, the device's items are taken, merged per item as before: an item it does not send is kept",
      landed(r) and set(got.get("items") or {}) == {"ac", "blankets"}
      and got["items"]["ac"].get("ok") is True, str(got.get("items")))

print("\nA gate check's status is judged on the items it will be stored with (review of 18 Dec, F3)")
ALL = {k: ({"ok": True, "photo": "/uploads/%s.jpg" % k} if ph else {"ok": True}) for k, ph in S.GATE_ITEMS}
AC_FAILED = dict(ALL, ac={"ok": False, "note": "not cold"})
NO_RELEASE = ["a bus can only be released when every item passed"]
NOT_TO_OFFICE = ["only a check with a failed item goes to the office"]


def started(rid, items):
    """A supervisor's gate round on b1 with these items; returns the stored copy and its stamp."""
    at = stamp()
    r = push(SUP, "gatechecks", {"id": rid, "busId": "b1", "driverId": "d-1", "status": "open", "startedAt": at,
                                 "items": items}, at)
    assert landed(r), r
    return row("gatechecks", rid)


copy, base = started("gc-2", ALL)
check("their phone fails the AC on a round where every item had passed",
      landed(push(SUP, "gatechecks", dict(copy, items=AC_FAILED), stamp(), base=base, touched=["items"])))
latest, lbase = row("gatechecks", "gc-2")
r = push(SUP, "gatechecks", dict(latest, status="released"), stamp(), base=lbase, touched=["status"])
check("releasing the bus from the latest copy is refused, as before", reasons(r) == NO_RELEASE, str(r))
r = push(SUP, "gatechecks", dict(copy, status="released"), stamp(), base=base, touched=["status"])
got, _ = row("gatechecks", "gc-2")
check("releasing it from the desk's old copy, where every item passed, is refused the same",
      r["applied"] == 0 and reasons(r) == NO_RELEASE, str(r))
check("  ...and the check stays open, the AC failed, released at no time",
      got.get("status") == "open" and got["items"]["ac"].get("ok") is False and not got.get("releasedAt"), str(got))
check("their phone re-checks the AC",
      landed(push(SUP, "gatechecks", dict(got, items=ALL), stamp(), base=row("gatechecks", "gc-2")[1],
                  touched=["items"])))
r = push(SUP, "gatechecks", dict(copy, status="released"), stamp(), base=base, touched=["status"])
got, _ = row("gatechecks", "gc-2")
check("  ...and then the same release from the desk's old copy lands, on the stored items",
      landed(r) and got.get("status") == "released" and got.get("releasedAt")
      and S._gate_outcome(got.get("items")) == "pass", str(r))

copy, base = started("gc-3", AC_FAILED)
check("a phone re-checks the AC on a round where it had failed",
      landed(push(SUP, "gatechecks", dict(copy, items=ALL), stamp(), base=base, touched=["items"])))
r = push(SUP, "gatechecks", dict(copy, status="awaiting"), stamp(), base=base, touched=["status"])
got, _ = row("gatechecks", "gc-3")
check("sending it to the office from the desk's old copy, where the AC failed, is refused as on the latest",
      r["applied"] == 0 and reasons(r) == NOT_TO_OFFICE, str(r))
check("  ...and the check stays open, every item passed, sent at no time",
      got.get("status") == "open" and S._gate_outcome(got.get("items")) == "pass" and not got.get("sentAt"),
      str(got))
copy, base = started("gc-4", AC_FAILED)
check("a phone retakes a photo on a round where the AC failed",
      landed(push(SUP, "gatechecks", dict(copy, items=dict(AC_FAILED, blankets={"ok": True, "photo": "/uploads/b2.jpg"})),
                  stamp(), base=base, touched=["items"])))
r = push(SUP, "gatechecks", dict(copy, status="awaiting"), stamp(), base=base, touched=["status"])
got, _ = row("gatechecks", "gc-4")
check("  ...and sending it to the office from the desk's old copy lands, on the stored items",
      landed(r) and got.get("status") == "awaiting" and got.get("sentAt")
      and got["items"]["blankets"].get("photo") == "/uploads/b2.jpg", str(r))

print("\nA go or a hold is about the sending the office looked at (contract 4.7, amendment of 22 Dec)")
# The server stamps `sentAt` each time the one who ran a check sends it to the office, and its items cannot change
# between one sending and the next, so `sentAt` says which check a person decided on. The put-back alone judged a
# decision made on an old copy against the stored check: "AC is fine for one trip", for a check where only the AC
# had failed, let the bus go on the same check held, re-checked and sent again since, now with a worn tyre nobody
# in the office had seen (p_gate_old_decision.py). bc79b27 refused it, the old copy's items being another check's.
SUP2 = {"id": "u-sup2", "role": "supervisor"}
DRV = {"id": "u-dr", "role": "driver"}
TYRES_FAILED = dict(ALL, tyres={"ok": False, "note": "rear left worn to the wire"})
SENT_AGAIN = ["this check was sent again after you opened it: look at it again, then decide"]
OWN_CHECK = ["you ran this check \u2014 somebody else decides go or hold"]


def step(actor, rid, **change):
    """`actor`, holding the latest copy of the check, changes `change`; returns the stored copy and its stamp."""
    copy, base = row("gatechecks", rid)
    r = push(actor, "gatechecks", dict(copy, **change), stamp(), base=base, touched=sorted(change))
    assert landed(r), r
    return row("gatechecks", rid)


def sent_twice(rid, again=TYRES_FAILED):
    """A check sent to the office with the AC failed, held by a supervisor, and sent again with `again`. Returns the
    copy the office had of the first sending, and its stamp."""
    started(rid, AC_FAILED)
    first, base = step(SUP, rid, status="awaiting")
    step(SUP2, rid, status="held", decision={"reason": "AC not cold"})
    step(SUP, rid, status="awaiting", items=again)
    return first, base


def decided(actor, rid, copy, status, reason, **pair):
    """`actor` decides on `copy`, the copy they looked at; the answer."""
    return push(actor, "gatechecks", dict(copy, status=status, decision={"reason": reason}), stamp(), **pair)


NAMED = ["decision", "status"]
for word, status, reason, again in (("go", "approved", "AC is fine for one trip", TYRES_FAILED),
                                    ("hold", "held", "fix the AC first", AC_FAILED)):
    rid = "gc-again-" + word
    first, base = sent_twice(rid, again)
    before, at = row("gatechecks", rid)
    r = decided(OWNER, rid, first, status, reason, base=base, touched=NAMED)
    check("a %s on the copy of a check held, re-checked and sent again since%s: refused, saying so" % (
              word, "" if again is TYRES_FAILED else ", the same item failed still"),
          reasons(r) == SENT_AGAIN and r["applied"] == 0, "%s, stored %s" % (r, row("gatechecks", rid)[0]))
    check("  ...and the check is as it was, waiting for the office", row("gatechecks", rid) == (before, at)
          and before["status"] == "awaiting", str(row("gatechecks", rid)))
    # The phone moves a pending change's base onto a newer copy it pulls (keepPending), so the base alone says nothing
    # of which sending was looked at: the record as the phone sent it does.
    r = decided(OWNER, rid, first, status, reason, base=at, touched=NAMED)
    check("  ...the same with its base at the stored row: refused the same, the record being the first sending's",
          reasons(r) == SENT_AGAIN and row("gatechecks", rid) == (before, at), str(r))
    r = decided(OWNER, rid, before, status, reason, base=at, touched=NAMED)
    got, _ = row("gatechecks", rid)
    check("  ...the same %s made on the second sending lands" % word,
          landed(r) and got["status"] == status and got["decision"].get("reason") == reason
          and got["decision"].get("by") == OWNER["id"] and got.get("sentAt") == before["sentAt"]
          and [d.get("by") for d in got.get("pastDecisions") or []] == [SUP2["id"]], "%s %s" % (r, got))
first, base = sent_twice("gc-again-own")
before = row("gatechecks", "gc-again-own")
r = decided(SUP, "gc-again-own", first, "approved", "fine for one trip", base=base, touched=NAMED)
check("the one who ran the check, deciding on the copy of its first sending: told it is not theirs to decide, as ever",
      reasons(r) == OWN_CHECK and row("gatechecks", "gc-again-own") == before, str(r))
# A copy older in other fields only, the sending the same: a driver may name the service after sending.
assert landed(push(OWNER, "drivers", {"id": "d-dr", "name": "Kesar", "busId": "b3", "driverSlot": 1,
                                      "status": "active", "userId": DRV["id"]}, stamp()))
for word, status in (("go", "approved"), ("hold", "held")):
    rid = "gc-service-" + word
    at = stamp()
    assert landed(push(DRV, "gatechecks", {"id": rid, "busId": "b3", "driverId": "d-dr", "status": "open",
                                           "startedAt": at, "items": AC_FAILED}, at))
    first, base = step(DRV, rid, status="awaiting")
    step(DRV, rid, serviceId="svc-7")
    r = decided(OWNER, rid, first, status, "seen at the gate", base=base, touched=NAMED)
    got, _ = row("gatechecks", rid)
    check("a %s on a copy from before the driver named the service, the sending the same: lands, the service kept"
          % word, landed(r) and got["status"] == status and got["decision"].get("by") == OWNER["id"]
          and got.get("serviceId") == "svc-7", "%s %s" % (r, got))
# A missing sentAt is only the same as a missing one: a row that holds none, as nothing the server stores today does.
for label, stored_at, seen_at, want in (("none stored, none on the copy: lands", None, None, []),
                                        ("none stored, one on the copy: refused", None, 1, SENT_AGAIN),
                                        ("one stored, none on the copy: refused", 1, None, SENT_AGAIN)):
    rid = "gc-unsent-%s-%s" % (stored_at, seen_at)
    started(rid, AC_FAILED)
    copy, base = step(SUP, rid, status="awaiting")
    bare = {k: v for k, v in copy.items() if k != "sentAt"}
    c = S.db()
    c.execute("UPDATE records SET data=? WHERE store='gatechecks' AND id=?",
              (json.dumps(copy if stored_at else bare), rid))
    c.commit()
    c.close()
    r = decided(OWNER, rid, copy if seen_at else bare, "approved", "fine for one trip", base=base, touched=NAMED)
    check("a go, sentAt %s" % label, reasons(r) == want and landed(r) == (not want), str(r))
# It says so only while nobody but the server writes it. The driver of a check could put the first sending's back on
# the second, and a go given on the first then landed.
for n, (label, pair) in enumerate((("without base and touched", lambda b: {}),
                                   ("naming it", lambda b: {"base": b, "touched": ["sentAt"]}))):
    rid = "gc-mark-%d" % n
    at = stamp()
    assert landed(push(DRV, "gatechecks", {"id": rid, "busId": "b3", "driverId": "d-dr", "status": "open",
                                           "startedAt": at, "items": AC_FAILED}, at))
    first, base = step(DRV, rid, status="awaiting")
    step(SUP2, rid, status="held", decision={"reason": "AC not cold"})
    second, at = step(DRV, rid, status="awaiting", items=TYRES_FAILED)
    r = push(DRV, "gatechecks", dict(second, sentAt=first["sentAt"]), stamp(), **pair(at))
    got, _ = row("gatechecks", rid)
    check("the driver writes the first sending's sentAt over the second's, %s: the server's stands" % label,
          got.get("sentAt") == second["sentAt"] and got["status"] == "awaiting", "%s %s" % (r, got))
    r = decided(OWNER, rid, first, "approved", "AC is fine for one trip", base=base, touched=NAMED)
    check("  ...and a go on the copy of the first sending is refused, saying so",
          reasons(r) == SENT_AGAIN and row("gatechecks", rid)[0]["status"] == "awaiting",
          "%s %s" % (r, row("gatechecks", rid)[0]))
before = row("gatechecks", "gc-mark-0")
unpulled = {k: v for k, v in before[0].items() if k != "sentAt"}
r = push(DRV, "gatechecks", dict(unpulled, serviceId="svc-old"), before[1] - 1)
check("a driver's older save, from before the phone had its sentAt: refused as stale, putting it back being no correction",
      reasons(r) == ["stale"] and row("gatechecks", "gc-mark-0") == before, str(r))
upd = stamp()
r = push(DRV, "gatechecks", dict(unpulled, serviceId="svc-7"), upd)
got, now = row("gatechecks", "gc-mark-0")
check("  ...a newer one lands with the server's, stamped later than it was sent, so that the phone pulls it",
      landed(r) and got.get("serviceId") == "svc-7" and got.get("sentAt") == before[0]["sentAt"] and now > upd,
      "%s %s at %s, sent at %s" % (r, got, now, upd))
# Without the pair nothing of this applies: bc79b27's verdicts, in its words.
first, base = sent_twice("gc-again-plain")
before = row("gatechecks", "gc-again-plain")
r = decided(OWNER, "gc-again-plain", first, "approved", "AC is fine for one trip")
check("without base and touched, a go on the copy of the first sending: refused as on bc79b27",
      reasons(r) == ["the office decides go or hold; it does not change the check"]
      and row("gatechecks", "gc-again-plain") == before, str(r))
r = decided(OWNER, "gc-again-plain", before[0], "approved", "fine for one trip")
check("  ...and on the second sending it lands", landed(r)
      and row("gatechecks", "gc-again-plain")[0]["status"] == "approved", str(r))
first, base = sent_twice("gc-again-same", AC_FAILED)
r = decided(OWNER, "gc-again-same", first, "approved", "AC is fine for one trip")
check("  ...and with the same item failed on both, refused on the first sending's copy, by its sentAt alone",
      reasons(r) == ["the office decides go or hold; it does not change the check"]
      and row("gatechecks", "gc-again-same")[0]["status"] == "awaiting", str(r))

print("\nThe guards judge a job card as it will be stored, as they judge the latest copy")
# A mechanic's note on their open copy of a card signed off since. The guard saw the phone's status, open, on a
# card stored verified, and refused it as a re-opening (review of 18 Dec, D in p_d2_nonr.py), on every Retry.
for rid in ("jc-note-old", "jc-note-new"):
    opened(rid)
copy, base = row("jobcards", "jc-note-old")
for rid in ("jc-note-old", "jc-note-new"):
    moved(SUP, rid, "done")
    moved(OWNER, rid, "verified")
signed, _ = row("jobcards", "jc-note-old")
r = push(MECH, "jobcards", dict(copy, notes="gas topped up"), stamp(), base=base, touched=["notes"])
got, _ = row("jobcards", "jc-note-old")
latest, lbase = row("jobcards", "jc-note-new")
r2 = push(MECH, "jobcards", dict(latest, notes="gas topped up"), stamp(), base=lbase, touched=["notes"])
got2, _ = row("jobcards", "jc-note-new")
check("a mechanic's note on their open copy of a card signed off since: lands, the card signed off as it was",
      landed(r) and got.get("notes") == "gas topped up" and all(
          got.get(k) == signed.get(k) for k in ("status", "closedBy", "closedAt", "verifiedBy", "verifiedAt")),
      "%s %s" % (r, got))
check("  ...as the same note on the latest copy does", landed(r2) and got2.get("notes") == "gas topped up"
      and got2.get("status") == "verified", "%s %s" % (r2, got2))
copy, base = opened("jc-hours-v")
moved(SUP, "jc-hours-v", "done")
moved(OWNER, "jc-hours-v", "verified")
r = push(MECH, "jobcards", dict(copy, notes="gas topped up", labourHours=6), stamp(), base=base,
         touched=["labourHours", "notes"])
check("  ...and with labour hours as well: refused, as on the latest copy, a signed-off card's hours being fixed",
      reasons(r) == ["a verified job's hours and costs cannot be changed \u2014 re-open it first"]
      and row("jobcards", "jc-hours-v")[0].get("labourHours") == 0, str(r))
copy, base = opened("jc-bus-v")
moved(SUP, "jc-bus-v", "done")
moved(OWNER, "jc-bus-v", "verified")
r = push(SUP, "jobcards", dict(copy, busId="b2"), stamp(), base=base, touched=["busId"])
got, _ = row("jobcards", "jc-bus-v")
check("a supervisor's bus change on an open copy of a card signed off since: refused, the owner's to make, "
      "as on the latest copy", reasons(r) == ["only an owner may move a verified job card to another bus"]
      and got.get("busId") == "b1" and got.get("status") == "verified", "%s %s" % (r, got))
copy, base = opened("jc-out", outside=False, externalVendor="")
sent_out = dict(copy, outside=True, externalVendor="Sharma AC Works")
assert landed(push(SUP, "jobcards", sent_out, stamp(), base=base, touched=changed(copy, sent_out)))
r = push(STORE, "jobcards", dict(copy, partRequests=[{"id": "pr-o", "partId": "p-o", "qty": 1}]), stamp(),
         base=base, touched=["partRequests"])
got, at = row("jobcards", "jc-out")
check("the store's part request on its copy of a card sent outside since: lands, and the card stays outside",
      landed(r) and got.get("outside") is True and got.get("externalVendor") == "Sharma AC Works"
      and [p.get("id") for p in got.get("partRequests") or []] == ["pr-o"], "%s %s" % (r, got))
r = push(STORE, "jobcards", {k: v for k, v in got.items() if k != "externalVendor"}, stamp(), base=at,
         touched=["externalVendor"])
check("  ...and naming the vendor without sending it is clearing it: refused, as the store sending it empty is",
      reasons(r) == [S.v2_outside.R_NOT_MANAGER]
      and row("jobcards", "jc-out")[0].get("externalVendor") == "Sharma AC Works", str(r))

print("\nWithout a valid pair, exactly as before (bc79b27 gives the same outcomes)")
# The auditor's case as it is today, the bug included: these pin the behaviour the contract keeps.
for n, (label, pair) in enumerate((("no base, as v1 and older phones push", lambda b: {}),
                                   ("base and no touched", lambda b: {"base": b}),
                                   ("touched that is text", lambda b: {"base": b, "touched": "notes"}),
                                   ("touched that is an object", lambda b: {"base": b, "touched": {"notes": 1}}),
                                   ("touched that holds a number", lambda b: {"base": b, "touched": [1]}),
                                   ("base that is text", lambda b: {"base": str(b), "touched": ["notes"]}),
                                   ("base that is a fraction", lambda b: {"base": b + 0.5, "touched": ["notes"]}),
                                   ("base that is true", lambda b: {"base": True, "touched": ["notes"]}),
                                   ("base below zero", lambda b: {"base": -1, "touched": ["notes"]}))):
    rid = "jc-x-%d" % n
    copy, base = opened(rid)
    closed(rid, copy, base)
    r = push(MECH, "jobcards", dict(copy, notes="compressor clutch replaced"), stamp(), **pair(base))
    got, _ = row("jobcards", rid)
    check("%s: applied, and the close is undone as before" % label,
          landed(r) and got["status"] == "open" and got.get("notes") == "compressor clutch replaced",
          "%s %s" % (r, got))
# Where nothing merges, a write stamped older than the stored row is refused "stale", as before; the same
# write with a valid pair is an edit on an old copy, and lands.
BUS = {"id": "b-s", "regNo": "RJ14 PA 2", "company": "Volvo", "model": "9400", "chassis": "C", "engine": "E"}
for n, (label, pair, want) in enumerate((("no base", lambda b: {}, "stale"),
                                         ("base and no touched", lambda b: {"base": b}, "stale"),
                                         ("base and touched", lambda b: {"base": b, "touched": ["company"]},
                                          "applied"))):
    rid = "b-s-%d" % n
    assert landed(push(OWNER, "buses", dict(BUS, id=rid), stamp()))
    copy, base = row("buses", rid)
    edited = stamp()
    assert landed(push(SUP, "buses", dict(copy, regNo="RJ14 PA 3"), stamp(), base=base, touched=["regNo"]))
    r = push(OWNER, "buses", dict(copy, company="Eicher"), edited, **pair(base))
    got, _ = row("buses", rid)
    if want == "stale":
        check("a bus edited on an old copy, stamped older, %s: refused stale, the stored row untouched" % label,
              r["rejected"] == 1 and r["refused"][0].get("reason") == "stale"
              and got["regNo"] == "RJ14 PA 3" and got["company"] == "Volvo", "%s %s" % (r, got))
    else:
        check("the same, %s: lands, with the newer registration and the device's company" % label,
              landed(r) and got["regNo"] == "RJ14 PA 3" and got["company"] == "Eicher", "%s %s" % (r, got))
# A pair on a store the contract gives none to is not read, as on bc79b27.
assert landed(push(OWNER, "parts", {"id": "p-s", "name": "Belt", "qty": 5}, stamp()))
copy, base = row("parts", "p-s")
edited = stamp()
assert landed(push(OWNER, "parts", dict(copy, qty=4), stamp()))
r = push(OWNER, "parts", dict(copy, name="V-belt"), edited, base=base, touched=["name"])
got, _ = row("parts", "p-s")
check("a part, which takes no pair, edited on an old copy with base and touched, stamped older: refused stale",
      reasons(r) == ["stale"] and got.get("qty") == 4 and got.get("name") == "Belt", "%s %s" % (r, got))

print("\nA delete is a delete, base or not")
rid = "b-del"
assert landed(push(OWNER, "buses", dict(BUS, id=rid), stamp()))
copy, base = row("buses", rid)
edited = stamp()
assert landed(push(SUP, "buses", dict(copy, regNo="RJ14 PA 4"), stamp(), base=base, touched=["regNo"]))
r = push(OWNER, "buses", dict(copy, _deleted=True), edited, base=base, touched=[])
got, _ = row("buses", rid)
check("a delete stamped older than the stored row, with base and touched: refused stale, as before",
      r["rejected"] == 1 and r["refused"][0].get("reason") == "stale" and not got.get("_deleted"), str(r))
r = push(OWNER, "buses", dict(copy, _deleted=True), stamp(), base=base, touched=[])
got, _ = row("buses", rid)
check("stamped newer: lands as sent, nothing put back (its registration is the old copy's, as before)",
      landed(r) and got.get("_deleted") is True and got["regNo"] == BUS["regNo"], str(got))

print("\nOnto a deleted record, exactly as before (W1 included)")
copy, base = opened("jc-tomb")
edited = stamp()
assert landed(push(OWNER, "jobcards", dict(copy, _deleted=True), stamp()))
r = push(OWNER, "jobcards", dict(copy, notes="late note"), edited, base=base, touched=["notes"])
check("the owner's edit on a copy from before the card was deleted, stamped older: refused stale, still deleted",
      reasons(r) == ["stale"] and row("jobcards", "jc-tomb")[0].get("_deleted") is True, str(r))
r = push(MECH, "jobcards", dict(copy, notes="late note"), stamp(), base=base, touched=["notes"])
check("a mechanic's, stamped after the delete: refused, as only somebody who may delete a card brings it back (W1)",
      reasons(r) == ["this was deleted, and only someone who may delete it can bring it back"]
      and row("jobcards", "jc-tomb")[0].get("_deleted") is True, str(r))
r = push(OWNER, "jobcards", dict(copy, notes="kept after all"), stamp(), base=base, touched=["notes"])
got, _ = row("jobcards", "jc-tomb")
check("the owner's, stamped after the delete: brings it back as sent, as on bc79b27",
      landed(r) and not got.get("_deleted") and got.get("notes") == "kept after all", str(got))

print("\nWhere the old copy starts, and the latest copy")
rid = "b-edge"
assert landed(push(OWNER, "buses", dict(BUS, id=rid), stamp()))
copy, base = row("buses", rid)
edited = stamp()
assert landed(push(SUP, "buses", dict(copy, regNo="RJ14 PA 5"), stamp(), base=base, touched=["regNo"]))
got, now_at = row("buses", rid)
r = push(OWNER, "buses", dict(got, company="Eicher"), edited, base=now_at, touched=["company"])
after, at = row("buses", rid)
check("base equal to the stored stamp, the phone's own stamp older: lands, stamped just above the stored row",
      landed(r) and after["company"] == "Eicher" and at == now_at + 1 and after.get("updatedAt") == at,
      "%s, stored %s at %s, was at %s, sent at %s" % (r, after, at, now_at, edited))
got, now_at = row("buses", rid)
r = push(OWNER, "buses", dict(got, model="9600"), edited, base=now_at - 1, touched=["model"])
check("base one below it is an old copy: lands", landed(r) and row("buses", rid)[0]["model"] == "9600", str(r))
got, now_at = row("buses", rid)
edited = stamp()
r = push(OWNER, "buses", dict(got, regNo="RJ14 PA 6", chassis="CH-9"), edited, base=now_at, touched=["chassis"])
after, at = row("buses", rid)
check("on the latest copy too, a field sent changed and not named is the stored row's; the one named lands",
      landed(r) and after["regNo"] == got["regNo"] and after["chassis"] == "CH-9", "%s %s" % (r, after))
check("  ...stamped above the phone's own edit, so the phone pulls the registration back",
      at > edited and after.get("updatedAt") == at, "stored at %s, sent at %s" % (at, edited))

print("\nW2. A reading the owner or a supervisor corrects from the latest copy may go down")
# The server-bugs report of 17 Dec, W2 (t_max_merge.py): odometer, lastServiceOdo and labour hours merge as
# "the larger wins" on every write, so a typed 1,250,000 km stayed 1,250,000 when the owner put 125,000, and
# the push still said applied. The rule is right for a device that never saw the higher reading; it is
# wrong for somebody who looked at it and put it right. A base equal to (or past) the stored stamp is that.
assert landed(push(OWNER, "buses", {"id": "b-w", "regNo": "RJ14 PA 9", "odometer": 1250000,
                                    "lastServiceOdo": 1240000}, stamp()))


def corrected(actor, store, rid, change, base_from=0, **pair):
    """`actor` corrects `change` on the copy it holds; the stored row afterwards, and the answer."""
    copy, at = row(store, rid)
    p = {"base": at + base_from, "touched": sorted(change)}
    p.update(pair)
    r = push(actor, store, dict(copy, **change), stamp(), **{k: v for k, v in p.items() if v is not None})
    return row(store, rid)[0], r


for who in (OWNER, SUP):
    rid = "jc-w-" + who["role"]
    opened(rid, labourHours=10)
    got, r = corrected(who, "jobcards", rid, {"labourHours": 4})
    check("the %s puts labour hours 10 down to 4 on the latest copy: stored 4" % who["role"],
          landed(r) and got.get("labourHours") == 4, "%s %s" % (r, got.get("labourHours")))
got, r = corrected(OWNER, "buses", "b-w", {"odometer": 125000, "lastServiceOdo": 124000})
check("the owner puts the odometer down to 125000 and the last service to 124000: both stored",
      landed(r) and got.get("odometer") == 125000 and got.get("lastServiceOdo") == 124000, str(got))
# A bus's own reading is the owner's alone to put down (owner, 22 Dec; test_small_rules.py has the rest of it).
got, r = corrected(SUP, "buses", "b-w", {"odometer": 120000, "lastServiceOdo": 119000, "company": "Volvo"})
check("a supervisor puts them down: they stay, and the rest of the save lands",
      landed(r) and (got.get("odometer"), got.get("lastServiceOdo"), got.get("company")) == (125000, 124000, "Volvo"), str(got))
opened("jc-w-m", labourHours=10)
for who in (MECH, STORE):
    got, r = corrected(who, "jobcards", "jc-w-m", {"labourHours": 4})
    check("a %s on the latest copy cannot: still 10, as before" % who["role"],
          landed(r) and got.get("labourHours") == 10, "%s %s" % (r, got.get("labourHours")))
for n, (label, kw) in enumerate((("an old base", {"base_from": -1}),
                                  ("no base, as v1 and older phones push", {"base": None, "touched": None}),
                                  ("base and no touched", {"touched": None}),
                                  ("a base that is text", {"base": "x"}))):
    rid = "jc-w-o-%d" % n
    opened(rid, labourHours=10)
    got, r = corrected(OWNER, "jobcards", rid, {"labourHours": 4}, **kw)
    check("the owner with %s cannot: still 10, as before" % label,
          r["applied"] == 1 and got.get("labourHours") == 10, "%s %s" % (r, got.get("labourHours")))
opened("jc-w-u", labourHours=10)
got, r = corrected(OWNER, "jobcards", "jc-w-u", {"labourHours": 4}, touched=[])
check("the owner's copy with hours 4 that does not name them: still 10, the hours being no change it made",
      landed(r) and got.get("labourHours") == 10, "%s %s" % (r, got.get("labourHours")))
opened("jc-w-n", labourHours=10)
got, r = corrected(OWNER, "jobcards", "jc-w-n", {"labourHours": None})
check("lowered, not cleared: the owner sending no hours on the latest copy keeps 10, as before",
      got.get("labourHours") == 10, str(got.get("labourHours")))
got, r = corrected(OWNER, "jobcards", "jc-w-n", {"labourHours": 12})
check("and a reading put up goes up, as before", landed(r) and got.get("labourHours") == 12, str(r))

print("\nA field a role never receives cannot be removed by naming it (v2_perms field redaction)")
# No role that writes buses, drivers, job cards, components or gate checks receives a redacted copy of that store
# today. The storekeeper, who receives a bus without its crew phone, is let write buses for this check alone.
writers = S.WRITE_ROLES["buses"]
S.WRITE_ROLES["buses"] = set(writers) | {"store"}
try:
    assert landed(push(OWNER, "buses", {"id": "b-red", "regNo": "RJ14 PA 11", "company": "Volvo",
                                        "crewPhone": "9000000099"}, stamp()))
    full, base = row("buses", "b-red")
    seen = S.redact_for(STORE, {"store": "buses", "data": full})["data"]
    check("the storekeeper's copy of the bus has no crew phone", "crewPhone" not in seen, str(seen))
    sent = dict({k: v for k, v in seen.items() if k != "_redacted"}, company="Eicher")
    r = push(STORE, "buses", sent, stamp(), base=base, touched=changed(full, sent))
    got, _ = row("buses", "b-red")
    check("its copy sent back with the crew phone named as removed: lands, and the crew phone is still there",
          landed(r) and got.get("crewPhone") == "9000000099" and got.get("company") == "Eicher",
          "%s %s" % (r, got))
finally:
    S.WRITE_ROLES["buses"] = writers

print("\nbase and touched are never stored in the record")
c = S.db()
leaked = [(s, i) for s, i, d in c.execute("SELECT store, id, data FROM records").fetchall()
          if isinstance(json.loads(d), dict) and ({"base", "touched"} & set(json.loads(d)))]
c.close()
check("no stored record holds either", not leaked, str(leaked[:5]))

print("\nThe stores a phone keeps a base for are the ones the server reads base and touched on")
# The third revision of 4.7 (19 Dec): touched names every field a phone changed and the server puts back every field
# it does not name, so the two share no list of fields any more. The check that stood here, v2/db.js R_FIELDS against
# the server's list of fields to put back (_TOUCHABLE), went with that list. What they share is the stores. A store a
# phone keeps a base for and the server does not read the pair on goes the plain way, its old copies refused stale;
# one the server reads it on and no phone keeps a base for is one where a client's empty touched would put back
# every field of the record.
src = open(os.path.join(HERE, "v2", "db.js"), encoding="utf-8").read()
body = re.search(r"const R_FIELDS = \{(.*?)\};", src, re.S)
client = set(re.findall(r"(\w+):\s*\[", body.group(1))) if body else set()
server = set(getattr(S, "_PAIRED_STORES", None) or ())
check("v2/db.js R_FIELDS's stores are the stores the server reads base and touched on",
      bool(client) and client == server, "client %s, server %s" % (sorted(client), sorted(server)))


def http(base_url, method, path, body=None, token=None):
    h = {"Content-Type": "application/json"}
    if token:
        h["Authorization"] = "Bearer " + token
    req = urllib.request.Request(base_url + path, method=method, headers=h,
                                 data=json.dumps(body).encode() if body is not None else None)
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            return resp.status, json.loads(resp.read())
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"null")


print("\nThrough /push and /pull")
from http.server import ThreadingHTTPServer  # noqa: E402
srv = ThreadingHTTPServer(("127.0.0.1", 0), S.Handler)
URL = "http://127.0.0.1:%d" % srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()
try:
    tok = {}
    for name, role in (("Owner", "owner"), ("Sup", "supervisor"), ("Mech", "mechanic")):
        pin = S.random_pin()
        u = S.create_user("Push Base " + name, role, pin)
        tok[role] = (u["id"], S.do_login(u["id"], pin)["token"])
    mech_id = tok["mechanic"][0]
    data = card("jc-http", assignees=[{"userId": mech_id}])
    st, b = http(URL, "POST", "/push", {"records": [{"store": "jobcards", "id": "jc-http", "data": data,
                                                       "updatedAt": stamp()}]}, tok["owner"][1])
    check("the owner opens a card (%s)" % st, st == 200 and b.get("applied") == 1, str(b))
    st, b = http(URL, "GET", "/pull?since=0", token=tok["mechanic"][1])
    mine = [x for x in b.get("records") or [] if x["store"] == "jobcards" and x["id"] == "jc-http"]
    check("the mechanic's phone has it", len(mine) == 1, str(b)[:200])
    copy, base, cursor = mine[0]["data"], mine[0]["updatedAt"], b.get("maxRev")
    st, b = http(URL, "POST", "/push", {"records": [{"store": "jobcards", "id": "jc-http", "updatedAt": stamp(),
                                                       "data": dict(copy, status="done"), "base": base,
                                                       "touched": ["status"]}]}, tok["supervisor"][1])
    check("the supervisor closes it (%s)" % st, st == 200 and b.get("applied") == 1, str(b))
    edited = stamp()
    st, b = http(URL, "POST", "/push", {"records": [{"store": "jobcards", "id": "jc-http", "updatedAt": edited,
                                                       "data": dict(copy, notes="compressor clutch replaced"),
                                                       "base": base, "touched": ["notes"]}]}, tok["mechanic"][1])
    check("the mechanic's offline note is answered 200, applied, nothing refused (%s)" % st,
          st == 200 and b.get("applied") == 1 and not b.get("refused"), str(b))
    st, b = http(URL, "GET", "/pull?since=%d" % cursor, token=tok["mechanic"][1])
    back = [x for x in b.get("records") or [] if x["store"] == "jobcards" and x["id"] == "jc-http"]
    got = back[0]["data"] if back else {}
    check("the mechanic's next pull brings the merged card: done, and their note",
          got.get("status") == "done" and got.get("notes") == "compressor clutch replaced", str(got))
    check("  ...stamped after their own edit, so their phone takes it over the copy it holds",
          (got.get("updatedAt") or 0) > edited, "%s vs %s" % (got.get("updatedAt"), edited))
    check("  ...with neither base nor touched in it", not ({"base", "touched"} & set(got)), str(sorted(got)))
finally:
    srv.shutdown()

print("\nRESULT: " + ("ALL PASS" if not FAILS else "%d FAILED -> %s" % (len(FAILS), FAILS)))
sys.exit(1 if FAILS else 0)
