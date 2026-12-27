#!/usr/bin/env python3
"""Each field of a record base and touched apply to, by each role that writes it, old copy or latest: as 4.7 says.

Contract 4.7 as revised on 19 Dec. A write of jobcards, buses, drivers, components or gatechecks, since 22 Dec
of breakdowns, vendors or purchases, and since 23 Dec of policies, claims, the garage's settings, fuel or def, sent
with `base` and `touched` keeps the stored value of every top-level field `touched` does not name, put back before the
guards; a field it names and leaves out stays out, unless a rule of 4.4 keeps it (a reading, a list, a map, a card's
parts, a piece's history) or the sender's role never receives it. push() holds such a field as None through the
guards (_keep_untouched), so that a guard reading a missing field as "keep" refuses its removal as it refuses its
clearing, and takes it out again after the merge. A guard that cannot take that None raises, and the push with it;
a field the put-back misses is a field changed behind the sender's back. test_push_base.py checks the rule, and
what the guards decide, on the fields people are known to change. This checks the rule on every field of a
realistic record of each store -- the shapes v2_layout_fleet.py's fleet and Next write: a job card open, sent
outside, closed, signed off; a bus; a crew record seated and one marked left; a tyre; a gate round open, with the
office (the office deciding), held (the one who ran it re-checking) and a driver's own with the office (the office
deciding, on a copy older in another field); a breakdown with its job card and hours; a supplier; a bill to pay and
one paid; a policy with its document and the two marks of a bus; a claim being written and one settled; the garage's
settings; a fill of diesel and one of AdBlue -- each field named and left out in turn, by each role that may write the
store, on the latest copy and on a copy from before somebody else's change.

What must hold, for each push:
  - push() answers it, applied or refused, and does not raise;
  - refused: the stored row is as it was;
  - applied: stamped above the stored row; the named field gone, or as stored where a rule, the sender's
    redaction or a guard keeps it (who closed a card and when, a signed-off card's sign-off, a card's crew against
    a mechanic, a departure against an old copy); every other field as stored, but what the server works out
    itself on a write it lets through (its stamps, a card's former crew once its crew is named, a check's
    failure record, when it was sent or released and its past decisions, a piece's refurbishment count);
    neither base nor touched in it.
And, per store, role and copy, a copy with every field changed and one the stored record has not got, none
named: every field as stored, or refused with the row as it was (no field the put-back misses).

What it does not judge is whether a push should have been refused: test_push_base.py does, case by case.

Drives push() against a throwaway SQLite file; 2,400 pushes, about ten seconds.

    /usr/bin/python3 test_push_base_fields.py
"""
import json
import os
import sys
import tempfile
import traceback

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
SUP2 = {"id": "u-sup2", "role": "supervisor"}
STORE = {"id": "u-st", "role": "store"}
MECH = {"id": "u-m1", "role": "mechanic"}
CM = {"id": "u-cm", "role": "crewmanager"}
DRV = {"id": "u-drv", "role": "driver"}
OFFICE = {"id": "u-off", "role": "office"}
GONE = object()


def check(label, cond, detail=""):
    print("  %s  %s" % ("ok " if cond else "FAIL", label))
    if not cond:
        if detail:
            print("        " + detail)
        FAILS.append(label)


_last = [0]


def stamp(above=0):
    """A device's clock at the moment it saves: never behind the server's, nor the stamp of the row it edits (the
    server stamps a write it corrects a little ahead), a little later each time."""
    _last[0] = max(_last[0] + 1, S.now_ms(), above + 1)
    return _last[0]


def push(actor, store, data, upd, rid=None, **pair):
    r = {"store": store, "id": rid or data["id"], "data": json.loads(json.dumps(data)), "updatedAt": upd}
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


def must(r, what):
    if not landed(r):
        raise AssertionError("setting the scene: %s was refused: %s" % (what, r))


def latest(actor, store, rid, **change):
    """`actor`, holding the latest copy, changes `change` and names it."""
    copy, base = row(store, rid)
    must(push(actor, store, dict(copy, **change), stamp(base), base=base, touched=sorted(change)),
         "%s's change of %s/%s" % (actor["role"], store, rid))


# The scenes. Each makes the record as stored through push(), by the people who make it, and returns (store, id,
# what others change since, what a writer changes alongside): the changes, in order and each by whom, that make a
# copy taken before them an old one; and, by writer, the change that writer's push makes as well as leaving a
# field out, named with it -- the office's decision on a check sent to it, its filler's re-check of a held one.
def card(rid, state):
    t0 = stamp()
    d = {"id": rid, "busId": "b1", "problem": "AC not cooling, compressor making noise", "priority": "medium",
         "status": "open", "reportedBy": SUP["id"], "assignedTo": MECH["id"],
         "assignees": [{"userId": MECH["id"], "work": "Mechanical"}, {"userId": "u-m2", "work": "Electrical"}],
         "beforePhotos": ["/uploads/b.jpg"], "afterPhotos": [], "billPhotos": [],
         "partsUsed": [{"partId": "p-1", "qty": 1, "cost": 1800}],
         "partRequests": [{"id": "pr-1", "partId": "p-2", "qty": 1}], "coreReturns": [],
         "busMoves": [], "labourHours": 1.5, "notes": "Checked and road tested.", "remark": "",
         "externalVendor": "", "externalCost": 0, "createdAt": t0, "odometer": 412000, "startAt": t0,
         "closedAt": None, "closedBy": None, "verifiedBy": None, "verifiedAt": None}
    must(push(OWNER, "jobcards", d, t0), "opening " + rid)
    if state == "outside":
        latest(SUP, "jobcards", rid, outside=True, externalVendor="Sharma AC Works", outsideCity="Varanasi",
               enterAt=t0)
    if state in ("done", "verified"):
        latest(MECH, "jobcards", rid, afterPhotos=["/uploads/a.jpg"], labourHours=2.5)
        latest(SUP, "jobcards", rid, status="done")
    if state == "verified":
        latest(OWNER, "jobcards", rid, status="verified")
    return "jobcards", rid, [(SUP, {"remark": "moved to Imran", "priority": "high",
                                    "assignees": [{"userId": MECH["id"], "work": "Mechanical"},
                                                  {"userId": "u-m3", "work": "Electrical"}]})], {}


def bus(rid, state):
    t0 = stamp()
    must(push(OWNER, "buses", {"id": rid, "regNo": "RJ14 PA 1023", "company": "Mahalaxmi Travels",
                               "model": "Volvo 9600 Sleeper", "chassis": "CH1234567", "engine": "ENG12345",
                               "odometer": 412000, "odometerAt": t0, "serviceIntervalKm": 10000,
                               "lastServiceOdo": 405000, "usesDef": True, "odoBroken": False,
                               "docs": [{"type": "Insurance", "number": "INS-1001", "expiry": t0 + 86400000 * 90}],
                               "photos": ["/uploads/bus.jpg"], "crewPhone": "9000000002", "docsFolderId": "f-1"},
                       t0), "making " + rid)
    return "buses", rid, [(OWNER, {"company": "Pink City Travels", "odoBroken": True, "odoBrokenAt": stamp(),
                                   "docs": [{"type": "Insurance", "number": "INS-1001",
                                             "expiry": t0 + 86400000 * 455}]})], {}


def crew(rid, state):
    t0 = stamp()
    d = {"id": rid, "name": "Ramesh Kumar Yadav", "crewRole": "driver", "busId": "b1", "driverSlot": 1,
         "userId": "u-drv-" + rid, "status": "active", "joinedAt": t0 - 86400000 * 300, "phone": "9812345678",
         "altPhone": "", "salaryMonthly": 16000, "emgName": "", "emgPhone": "", "photo": "", "address": "Dausa",
         "tripsLogged": 120, "license": "RJ14-0000012345", "createdAt": t0 - 86400000 * 300,
         "docs": {"license": {"number": "RJ14-0000012345", "expiry": "2028-01-31", "photo": ""}}}
    must(push(SUP, "drivers", d, t0), "making " + rid)
    if state == "left":
        latest(CM, "drivers", rid, status="left", busId=None, driverSlot=None, leftAt=stamp(),
               leftReasonKey="resigned", leftReason="Resigned", leftNote="", rehire="ask")
        return "drivers", rid, [(SUP, {"phone": "9812345679", "rehire": "yes"})], {}
    return "drivers", rid, [(SUP, {"busId": "b2", "driverSlot": 2, "phone": "9812345679"})], {}


def piece(rid, state):
    t0 = stamp()
    must(push(STORE, "components", {"id": rid, "kind": "tyre", "label": "Tyre FL", "serial": "MRF-12345",
                                    "busId": "b1", "position": "FL", "state": "in-service", "installedAt": t0,
                                    "installedOdo": 405000, "lifeKm": 60000, "maxRefurb": 2, "refurbCount": 0,
                                    "cost": 21500, "history": [{"id": "h-1", "type": "install", "at": t0,
                                                                "odo": 405000, "busId": "b1", "position": "FL",
                                                                "note": "New tyre fitted"}]}, t0), "making " + rid)
    return "components", rid, [(SUP, {"label": "Tyre FL (retread)", "cost": 23800})], {}


ALL = {k: ({"ok": True, "photo": "/uploads/%s.jpg" % k} if ph else {"ok": True}) for k, ph in S.GATE_ITEMS}
AC_FAILED = dict(ALL, ac={"ok": False, "note": "not cold"})
TYRES_FAILED = dict(ALL, tyres={"ok": False, "note": "rear left worn"})
HOLD = {"status": "held", "decision": {"reason": "AC not cold, fix before the trip"}}


def gate(rid, state):
    t0 = stamp()
    who, crew_id, bus_id = (DRV, "d-own", "b9") if state == "driver" else (SUP, "d-gate", "b1")
    must(push(who, "gatechecks", {"id": rid, "busId": bus_id, "driverId": crew_id, "status": "open", "startedAt": t0,
                                  "date": "2026-12-19", "selfie": "/uploads/selfie.jpg", "faceVerified": True,
                                  "lat": 26.9, "lng": 75.8, "items": AC_FAILED, "serviceId": "svc-1"}, t0),
         "starting " + rid)
    go = {"status": "approved", "decision": {"reason": "spare fitted, fit to go"}}
    if state == "driver":
        # Since: the driver, who may, names the service of the check they sent. The sending is the same one, so the
        # office's decision on the copy from before it stands, and the service with it.
        latest(DRV, "gatechecks", rid, status="awaiting")
        return "gatechecks", rid, [(DRV, {"serviceId": "svc-2"})], {SUP["id"]: HOLD, OWNER["id"]: go}
    if state in ("awaiting", "held"):
        latest(SUP, "gatechecks", rid, status="awaiting")
    if state == "held":
        latest(OWNER, "gatechecks", rid, **HOLD)
        # Held, the round goes back to the one who ran it, who re-checks it: open again, the AC passed.
        return "gatechecks", rid, [(SUP, {"status": "open", "items": ALL})], {SUP["id"]: {"status": "open"}}
    if state == "awaiting":
        # Since: held, re-checked, sent to the office again with another item failed (F3). The office decides, and on
        # the copy of the first sending is refused, whatever it names (contract 4.7, amendment of 22 Dec).
        return "gatechecks", rid, [(OWNER, HOLD), (SUP, {"status": "awaiting", "items": TYRES_FAILED})], {
            SUP2["id"]: HOLD, OWNER["id"]: go}
    return "gatechecks", rid, [(SUP, {"serviceId": "svc-2", "items": dict(AC_FAILED, blankets={
        "ok": True, "photo": "/uploads/blankets-2.jpg"})})], {}


def trouble(rid, state):
    t0 = stamp()
    must(push(SUP, "breakdowns", {"id": rid, "busId": "b1", "system": "brakes", "description": "Pedal soft near Shahpura",
                                  "at": t0 - 3600000, "place": "Shahpura", "odometer": 412000, "downtimeHours": None,
                                  "towed": False, "jobId": None, "reportedBy": SUP["id"], "createdAt": t0}, t0),
         "logging " + rid)
    # Since: the job card made for it on one phone, while the hours off the road are typed at the desk.
    return "breakdowns", rid, [(SUP2, {"jobId": "jc-1", "towed": True})], {}


def supplier(rid, state):
    t0 = stamp()
    must(push(STORE, "vendors", {"id": rid, "name": "Sharma Auto Spares", "category": "Filters", "isRepairVendor": False,
                                 "phone": "9829012345", "email": "", "gstin": "", "city": "Jaipur", "notes": "",
                                 "createdAt": t0}, t0), "making " + rid)
    return "vendors", rid, [(SUP, {"phone": "9829054321", "gstin": "08ABCDE1234F1Z5"})], {}


def bill(rid, state):
    t0 = stamp()
    must(push(STORE, "purchases", {"id": rid, "supplier": "Sharma Auto Spares", "vendorId": "vend-1", "billNo": "SA-77",
                                   "billPhoto": "/uploads/bill.jpg", "amount": 4800, "items": "Clutch plate x2",
                                   "lines": [{"partId": "p-1", "qty": 2, "cost": 2400}], "paymentStatus": "pending",
                                   "paidAt": None, "paidBy": None, "at": t0, "by": STORE["id"], "gstin": "",
                                   "readByAi": {"at": t0, "total": 4800}}, t0), "entering " + rid)
    if state == "paid":
        latest(SUP, "purchases", rid, paymentStatus="paid", paidAt=stamp(), paidBy=SUP["id"])
    # Since: the office corrects the bill. The storekeeper changes nothing on it (owner, 22 Dec); a supervisor marks it paid.
    pay = {"paymentStatus": "paid", "paidAt": stamp(), "paidBy": SUP["id"]}
    return "purchases", rid, [(OWNER, {"amount": 4700, "billNo": "SA-78"})], {} if state == "paid" else {SUP["id"]: pay}


PDF = "/uploads/" + "a" * 32 + ".pdf"


def policy(rid, state):
    """A bus's policy with its document, or one of the two marks a bus can have. What it is, its bus and its last day are
    its id."""
    t0, bus_id = stamp(), "b-" + rid
    if state == "term":
        rid, since = "po-%s-2027-12-31" % bus_id, {"premium": 41000, "number": "OG-26/2"}
        d = {"kind": "policy", "number": "OG-26/1", "start": "2027-01-01", "expiry": "2027-12-31", "premium": 40000,
             "idv": 900000, "cover": "comp", "pdf": [PDF], "how": "typed", "renews": "po-%s-2026-12-31" % bus_id}
    elif state == "off":
        rid, since = "off-" + bus_id, {"reason": "scrapped"}
        d = {"kind": "off", "on": True, "reason": "other", "otherWhy": "lent for a month"}
    else:
        rid, since = "hand-" + bus_id, {"note": "with the agent, 2nd call"}
        d = {"kind": "hand", "on": True, "note": "with the agent"}
    must(push(SUP, "policies", dict(d, id=rid, busId=bus_id), t0), "saving " + rid)
    if state == "term":
        latest(OWNER, "policies", rid, idv=905000)          # so it says who changed it, too
    return "policies", rid, [(SUP2, since)], {}


def claim(rid, state):
    """A claim being written, or one the insurer was told about by phone, followed step by step and settled."""
    t0, inc = stamp(), "i-" + rid
    rid = "cl-" + inc
    if state == "draft":
        must(push(SUP, "claims", {"id": rid, "incidentId": inc, "busId": "b1", "accidentAt": t0 - 3600000, "place": "Shahpura",
                                  "note": "hit a gate", "photos": ["/uploads/dent.jpg"], "attach": {"licence": True}}, t0), "writing " + rid)
        return "claims", rid, [(OWNER, {"note": "hit a gate, driver hurt", "place": "Shahpura toll"})], {}
    must(push(SUP, "claims", {"id": rid, "incidentId": inc, "note": "hit a gate", "photos": ["/uploads/dent.jpg"],
                              "toldHow": "phone", "toldRef": "R-1", "toldOtherWayAt": t0}, t0), "telling " + rid)
    latest(SUP, "claims", rid, claimNo="CL-9", survey={"name": "Mr Sharma", "date": "2026-12-01", "phone": ""},
           estimate={"amount": 95000, "date": "2026-12-02"})
    latest(SUP, "claims", rid, approved={"amount": 90000, "date": "2026-12-03"}, notClaimSuggest={"why": "small"},
           paid={"how": "us", "amount": 90000, "date": "2026-12-04", "ref": "UTR"})
    latest(SUP, "claims", rid, closed={"how": "settled", "date": "2026-12-05"})
    return "claims", rid, [(OWNER, {"estimate": {"amount": 120000, "date": "2026-12-02"}, "claimNo": "CL-10"})], {}


def garage(rid, state):
    """The garage's settings: one row, written by the settings pages, by the insurers' and by a policy's save."""
    t0 = stamp()
    must(push(OWNER, "meta", {"key": "garage", "biz": "Test Travels", "labourRate": 250, "lateAfter": "09:30", "radius": 200,
                              "insurers": [{"id": "in-1", "name": "Alpha", "email": "claims@alpha.example", "cc": [], "hours": 48}],
                              "policyInsurer": {"OG-26/1": "in-1"}}, t0, rid="garage"), "the settings")
    return "meta", "garage", [(SUP, {"policyInsurer": {"OG-26/1": "in-1", "NIA-7": "in-1"}, "labourRate": 300})], {}


def another(store, scene, data, n):
    """(the id of the `n`th copy of a scene, what of the record goes with it): a policy's id names its bus, a claim's its
    accident, and the garage's settings are the one row there is."""
    if store == "policies":
        mine = "%s-%d" % (data["busId"], n)
        return scene.replace(data["busId"], mine, 1), {"busId": mine}
    if store == "claims":
        return "%s-%d" % (scene, n), {"incidentId": "%s-%d" % (data["incidentId"], n)}
    return (scene if store == "meta" else "%s-%d" % (scene, n)), {}


def fill(rid, state):
    t0 = stamp()
    d = {"id": rid, "busId": "b1", "at": t0 - 86400000, "loggedAt": t0, "by": STORE["id"], "litres": 212.4,
         "cost": 19600, "odometer": 453634}
    if state == "fuel":
        d.update({"full": True, "pump": "IOCL Shahpura", "place": "26.90000, 75.80000", "lat": 26.9, "lng": 75.8,
                  "odoBelowLast": 454000})
    must(push(STORE, state, d, t0), "logging " + rid)
    # Since: the crew manager puts the day right while the litres are being corrected from the pump's bill.
    return state, rid, [(CM, {"at": t0 - 2 * 86400000, "cost": 19650})], {}


SCENES = [(card, "open", (OWNER, SUP, STORE, MECH)), (card, "outside", (OWNER, SUP, STORE, MECH)),
          (card, "done", (OWNER, SUP, STORE, MECH)), (card, "verified", (OWNER, SUP, STORE, MECH)),
          (bus, "", (OWNER, SUP)),
          (crew, "seated", (OWNER, SUP, CM)), (crew, "left", (OWNER, SUP, CM)),
          (piece, "", (OWNER, SUP, STORE, CM)),
          (gate, "open", (SUP, SUP2, OWNER)), (gate, "awaiting", (SUP, SUP2, OWNER)),
          (gate, "held", (SUP, SUP2, OWNER)), (gate, "driver", (DRV, SUP, OWNER)),
          (trouble, "", (OWNER, SUP)), (supplier, "", (OWNER, SUP, STORE)),
          (bill, "pending", (OWNER, SUP, STORE)), (bill, "paid", (OWNER, SUP, STORE)),
          (policy, "term", (OWNER, SUP, OFFICE)), (policy, "off", (OWNER, SUP, OFFICE)), (policy, "hand", (OWNER, SUP, OFFICE)),
          (claim, "draft", (OWNER, SUP)), (claim, "settled", (OWNER, SUP)), (garage, "", (OWNER, SUP)),
          (fill, "fuel", (OWNER, SUP, CM, STORE)), (fill, "def", (OWNER, SUP, CM, STORE))]

# What the server works out itself on a write it lets through, whatever the body held: a piece's refurbishment
# count from its history (contract 4.3; the fleet's pieces carry a count their history does not bear out), and a
# check's record of the items that ever failed, kept by the filler's path from the stored items. A card's former
# crew is worked out from the crew, and changes only when the crew does.
# A policy and a mark say who changed them and when, and a policy how its number reads without spaces; a claim, who gave
# its number and when, and what it was closed and reopened as.
# A gate check's board, and when it was read, are read again by the server whenever the check's status changes
# (crew-hazri-contract.md §8): who sat on the bus when it was let go, whatever the body held.
SERVER_WORKS_OUT = {"components": ("refurbCount",), "gatechecks": ("failedBefore", "board", "boardAt"),
                    "policies": ("changedBy", "changedAt", "numberKey", "by", "at"),
                    "claims": ("claimNoBy", "claimNoAt", "toldOtherWayBy", "closeLog", "suggestLog")}
FROM_THE_CREW = ("assignees", "assignedTo")
KEY = {"meta": "key"}              # the field a record's own id stands in, where it is not `id`


def kept(store, field, actor, stored, old):
    """Whether the stored value of a field a write names and leaves out comes back: by a rule of 4.4 (a reading, a
    list, a map, read from the merge's own tables; a card's parts and a piece's history, which their guards keep),
    because the sender's role never receives it (no writer of these stores is sent a redacted copy today), by a
    guard that keeps it whatever the body says (who closed a card, and when, for as long as it is closed; a signed-off
    card's sign-off; and a card's crew against a mechanic, who does not set it), because it is the record's own key,
    which push() takes from the envelope, because it is the server's own mark on a gate check, which the one who ran it cannot take off (when it
    was sent or released, the decisions before the last, its night and first receipt), because nobody takes off who logged a fill and when, or because a departure stands against an old copy, its
    status named or not (review of 18 Dec, R2-1)."""
    if field == KEY.get(store, "id") or (store == "drivers" and old and field == "status"
                                         and stored.get("status") in ("left", "archived")):
        return True
    seen = S.redact_for(actor, {"store": store, "data": stored})
    if seen is None or field not in seen["data"]:
        return True
    if (field in (S._MERGE_UNION_BY.get(store) or {}) or field in S._MERGE_MAX.get(store, ())
            or field in S._MERGE_NONNULL_MAX.get(store, ()) or field in S._MERGE_BY_KEY.get(store, ())
            or (store, field) in (("jobcards", "partsUsed"), ("components", "history"))
            or store == "gatechecks" and field in ("sentAt", "releasedAt", "pastDecisions")
            # the night it belongs to and when it first reached the server (crew-hazri-contract.md §8)
            or store == "gatechecks" and field in ("night", "receivedAt")
            or store in ("fuel", "def") and field in ("by", "loggedAt")
            # who entered a policy, and its document, which stays until another is there
            or store == "policies" and field in ("enteredBy", "enteredAt", "pdf")
            # what the insurer was told, once told
            or store == "claims" and stored.get("toldOtherWayAt")
            and field in S.claim_mail.DRAFT_FIELDS + S.claim_mail.TOLD_FIELDS):
        return True
    return store == "jobcards" and (
        field == "closedBy" or field == "closedAt" and stored.get("status") in ("done", "verified")
        or field in ("verifiedBy", "verifiedAt") and stored.get("status") == "verified"
        or field in FROM_THE_CREW and actor["role"] == "mechanic")


def judge(store, rid, actor, old, before, at_before, r, named, sent):
    """The invariant, for one push of `sent` naming `named`. Returns a list of what is wrong."""
    wrong = []
    if not isinstance(r, dict) or r.get("applied", 0) + r.get("rejected", 0) != 1:
        return ["not answered: %r" % (r,)]
    after, at = row(store, rid)
    if r["applied"] != 1:
        if (after, at) != (before, at_before):
            wrong.append("refused %s, and the row changed" % r["refused"])
        return wrong
    if at == at_before and S._same_except(before, dict(sent, **{KEY.get(store, "id"): rid}), S._REPLAY_STAMPED.get(store, ())):
        # The replay check judges what the phone sent, a null and a missing field alike: what it sent is what is
        # stored, so it is answered applied and nothing is written.
        if after != before:
            wrong.append("taken as a replay, and the row changed")
        return wrong
    if at <= at_before or after.get("updatedAt") != at:
        wrong.append("stamped %s, not above the stored row's %s" % (at, at_before))
    if {"base", "touched"} & set(after):
        wrong.append("base or touched stored")
    may = set(S._META) | set(SERVER_WORKS_OUT.get(store, ()))
    if store == "jobcards" and set(named) & set(FROM_THE_CREW):
        may.add("prevAssignees")
    if store == "gatechecks" and set(named) & {"status", "decision"}:
        may.update(("pastDecisions", "sentAt", "releasedAt"))
    for f in (set(before) | set(after)) - may:
        was, now = before.get(f, GONE), after.get(f, GONE)
        if f in named and f not in sent:
            want = was if kept(store, f, actor, before, old) else GONE
            # A null kept is a null or no field, alike to every reader (the server's own replay check included).
            if now is not want and (want is GONE or now != want) and not (want is None and now is GONE):
                wrong.append("%s named and left out: %s, want %s" % (
                    f, "gone" if now is GONE else json.dumps(now)[:60],
                    "gone" if want is GONE else json.dumps(want)[:60]))
        elif f not in named and now is not was and now != was:
            wrong.append("%s not named: %s, stored %s" % (
                f, "gone" if now is GONE else json.dumps(now)[:60], "gone" if was is GONE else json.dumps(was)[:60]))
    return wrong


def junk(v):
    """A value unlike `v`, of a shape a phone might hold."""
    if isinstance(v, bool):
        return not v
    if isinstance(v, (int, float)):
        return v + 7
    if isinstance(v, str):
        return v + " (phone)"
    if isinstance(v, list):
        return [{"id": "junk", "partId": "p-junk", "qty": 9}]
    if isinstance(v, dict):
        return {"junk": {"ok": True}}
    return "phone"


def clone(store, template, rid, own):
    """The stored record `template` again under `rid`, as stored: one scene made through push() serves every case."""
    data = dict(json.loads(json.dumps(template[0])), id=rid, **own)
    with S._lock:
        c = S.db()
        try:
            S._upsert_record(c, store, rid, data, template[1], S._base_rev(c))
            c.commit()
        finally:
            c.close()


S.bootstrap()
# The crew a gate round names, seated on the bus the round is for, and a driver who has a login and runs their own.
must(push(OWNER, "drivers", {"id": "d-gate", "name": "Kesar Singh", "busId": "b1", "driverSlot": 1,
                             "status": "active"}, stamp()), "seating d-gate")
must(push(OWNER, "drivers", {"id": "d-own", "name": "Bhola Ram", "busId": "b9", "driverSlot": 1, "status": "active",
                             "userId": DRV["id"]}, stamp()), "seating d-own")
answered = raised = pushes = 0
problems, tally, decided = [], {}, set()
n = 0
for make, state, writers in SCENES:
    store, scene, since, along = make("%s-%s" % (make.__name__, state or "x"), state)
    template = row(store, scene)
    keys = sorted(k for k in template[0] if k not in S._META)
    for actor in writers:
        also = along.get(actor["id"], {})
        for old in (False, True):
            # Each field of the record as stored, named and left out in turn; then none named, every field changed.
            for k in keys + [None]:
                n += 1
                rid, own = another(store, scene, template[0], n)
                clone(store, template, rid, own)
                copy, base = row(store, rid)
                if old:
                    for by, change in since:
                        latest(by, store, rid, **change)
                before, at_before = row(store, rid)
                if k is None:
                    # And a field the stored record has not got, which the phone has and does not name.
                    sent = dict({f: (v if f in S._META or f == "id" else junk(v)) for f, v in copy.items()},
                                phoneNote="(phone)", **also)
                    named = sorted(also)
                else:
                    sent = dict({f: v for f, v in copy.items() if f != k}, **{f: v for f, v in also.items() if f != k})
                    named = sorted(set(also) | {k})
                pushes += 1
                where = "%s %s, %s %s on %s copy%s, %s" % (
                    store, state, actor["role"], actor["id"], "an old" if old else "the latest",
                    " deciding" if "decision" in also else " re-checking" if also else "",
                    "every field changed, none named" if k is None else "%s named and left out" % k)
                try:
                    r = push(actor, store, sent, stamp(at_before), rid=rid, base=base, touched=named)
                except Exception:
                    raised += 1
                    problems.append("%s: raised %s" % (where, traceback.format_exc().splitlines()[-1]))
                    continue
                answered += 1
                key = (store, "applied" if r.get("applied") == 1 else "refused")
                tally[key] = tally.get(key, 0) + 1
                if "decision" in also and r.get("applied") == 1:
                    decided.add((state, old))
                wrong = judge(store, rid, actor, old, before, at_before, r, named, sent)
                if wrong:
                    problems.append("%s: %s" % (where, "; ".join(wrong)))
print("%d pushes, %d answered, %d raised, %d with a field wrong" % (pushes, answered, raised, len(problems)))
print("  " + ", ".join("%s %d applied, %d refused" % (st, tally.get((st, "applied"), 0), tally.get((st, "refused"), 0))
                       for st in sorted(S._PAIRED_STORES)))
check("every store that takes base and touched has a record here",
      {st for st, _ in tally} == set(S._PAIRED_STORES), str(sorted(set(S._PAIRED_STORES) - {st for st, _ in tally})))
for p in problems[:40]:
    print("   " + p)
check("every push is answered, applied or refused, and none raises", raised == 0 and answered == pushes,
      "%d raised" % raised)
check("every field not named is as stored, a named one left out is gone unless a rule keeps it, nothing refused "
      "changes the row", not problems, "%d wrong" % len(problems))
check("the office's decision lands on the latest copy and on one older in another field, and never on the copy of a "
      "sending before the last (contract 4.7, amendment of 22 Dec)",
      decided == {("awaiting", False), ("driver", False), ("driver", True)}, str(sorted(decided)))
print("\nRESULT: " + ("ALL PASS" if not FAILS else "%d FAILED -> %s" % (len(FAILS), FAILS)))
sys.exit(1 if FAILS else 0)
