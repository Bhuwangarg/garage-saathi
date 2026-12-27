#!/usr/bin/env python3
"""The old-claim rules (old_claims.py), called directly: no server, no database.

old-claims-in-app-contract.md sections 2.1, 2.2, 4.1, 4.2, 7.3. Three things this file holds, each because getting
it wrong is silent:

  * The nine rows answer in the contract's order. Two rows holding at once is the only way an order shows, so the
    fixture has a case for each pair that matters (test_old_claims_terms.json, which the JS half reads too).
  * A closed claim is never brought in: `repudiated` is as closed as `settled`.
  * Every by is the importer and every at is the batch's one server time, because the device's "picked up" is a
    strict `>` against it (contract 4.3).

    python3 test_old_claims_rules.py
"""
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import insurance_rules as R  # noqa: E402
import old_claims as O  # noqa: E402

fails = []


def check(name, cond):
    if not cond:
        fails.append(name)
        print("FAIL", name)


with open(os.path.join(HERE, "test_old_claims_terms.json"), encoding="utf-8") as f:
    TERMS = json.load(f)

# ---- constants
check("TOLD_BEFORE", O.TOLD_BEFORE == "before")
check("CLOSED_STAGES", O.CLOSED_STAGES == ("settled", "closed", "repudiated"))
check("BATCH_MAX", O.BATCH_MAX == 50)

# ---- fixture: ids, drive ids, stages, claim number keys
for c in TERMS["trackerIds"]:
    check("tracker_id_ok %r" % c["in"], O.tracker_id_ok(c["in"]) is c["ok"])
for c in TERMS["driveIds"]:
    check("drive_id_ok %r" % c["in"], O.drive_id_ok(c["in"]) is c["ok"])
for c in TERMS["stages"]:
    check("is_open_stage %r" % c["in"], O.is_open_stage(c["in"]) is c["open"])
for c in TERMS["claimNoKeys"]:
    check("claim_no_key %r" % c["in"], O.claim_no_key(c["in"]) == c["key"])
check("tracker_id_ok not text", not O.tracker_id_ok(None) and not O.tracker_id_ok(12))
check("drive_id_ok not text", not O.drive_id_ok(None))
check("drive_id_ok trailing newline", not O.drive_id_ok("a" * 10 + "\n"))
check("is_open_stage not text", O.is_open_stage(None) is False)

# ---- the three ids
check("old_claim_id", O.old_claim_id("TRK-100") == "cl-old-TRK-100")
check("old_claim_id trims", O.old_claim_id("  TRK-100 ") == "cl-old-TRK-100")
check("old_incident_id", O.old_incident_id("TRK-100") == "old-TRK-100")
check("old_note_id", O.old_note_id("TRK-100") == "cn-old-TRK-100")
check("ids of a bad tracker id", O.old_claim_id("-x") is None and O.old_incident_id("-x") is None
      and O.old_note_id("") is None)
check("is_old_claim_id", O.is_old_claim_id("cl-old-x") and not O.is_old_claim_id("cl-abc")
      and not O.is_old_claim_id(None))

# ---- bus_for
BUSES = [
    {"id": "b-1", "regNo": "MP09ZZ1111"},
    {"id": "b-2", "regNo": "MP 09 ZZ 2222"},
    {"id": "b-3", "regNo": "mp 09 zz 3333"},
    {"id": "b-4", "regNo": "MP09ZZ3333"},
    {"id": "b-9", "regNo": "MP09ZZ9999", "_deleted": True},
    {"id": "b-5", "regNo": "MP 09 ZZ 4444"},
    {"id": "b-6", "regNo": "mp09zz4444"},
]
check("bus_for one", O.bus_for("mp 09 zz 1111", BUSES) == "b-1")
check("bus_for written another way", O.bus_for("MP09ZZ2222", BUSES) == "b-2")
check("bus_for several: canonical regNo wins", O.bus_for("MP09ZZ3333", BUSES) == "b-4")
check("bus_for several, none canonical: lowest id", O.bus_for("MP09ZZ4444", BUSES) == "b-5")
check("bus_for none", O.bus_for("MP09ZZ5555", BUSES) is None)
check("bus_for a deleted bus is not a match", O.bus_for("MP09ZZ9999", BUSES) is None)
check("bus_for not a registration", O.bus_for("1217", BUSES) is None and O.bus_for("", BUSES) is None
      and O.bus_for(None, BUSES) is None)
check("bus_for no buses", O.bus_for("MP09ZZ1111", []) is None and O.bus_for("MP09ZZ1111", None) is None)

# ---- item_problem
T = "2026-12-26"


def item(**kw):
    b = {"trackerId": "TRK-100", "stage": "survey", "toldOn": "2026-11-02"}
    b.update(kw)
    return b


check("item_problem none for a good item", O.item_problem(item(), T) is None)
check("item_problem not an object", O.item_problem("x", T) == ("trackerId", "this is not a claim record"))
check("item_problem trackerId words", O.item_problem(item(trackerId="-x"), T) == (
    "trackerId", "trackerId: the tracker id must be 2 to 60 letters, digits, - or _"))
check("item_problem toldOn words", O.item_problem(item(toldOn="2026-02-30"), T) == (
    "toldOn", "toldOn: the date must be a real day, as YYYY-MM-DD"))
check("item_problem toldOn missing is no problem now (row 5 is gone)", O.item_problem(item(toldOn=None), T) is None)
check("item_problem amount string", O.item_problem(item(amountClaimed="1000"), T) == (
    "amountClaimed", "amountClaimed: the amount is whole rupees"))
check("item_problem amount bool", O.item_problem(item(amountClaimed=True), T)[0] == "amountClaimed")
check("item_problem amount float", O.item_problem(item(amountClaimed=10.5), T)[0] == "amountClaimed")
check("item_problem amount zero", O.item_problem(item(amountClaimed=0), T) is None)
# The same words a push gives for the same step.
BAD_PHONE = R.step_problem("survey", {"name": "Rao", "phone": "98ab", "date": None})
check("step_problem phone words", BAD_PHONE == "survey: the phone is at most 15 digits, spaces, + or -")
check("item_problem bad phone = step_problem's words",
      O.item_problem(item(surveyor={"name": "Rao", "phone": "98ab"}), T) == ("surveyor", BAD_PHONE))
BAD_AMT = R.step_problem("estimate", {"amount": "1000", "date": "2026-11-02"})
check("item_problem string amount carries step_problem's words",
      BAD_AMT.split(": ", 1)[1] == "the amount is whole rupees"
      and O.item_problem(item(amountClaimed="1000"), T)[1].endswith(BAD_AMT.split(": ", 1)[1]))
check("item_problem surveyor no name", O.item_problem(item(surveyor={"name": " ", "phone": ""}), T) == (
    "surveyor", R.step_problem("survey", {"name": "", "phone": "", "date": None})))
check("item_problem surveyor name 81", O.item_problem(item(surveyor={"name": "n" * 81, "phone": ""}), T)[0] == "surveyor")
check("item_problem surveyor ok", O.item_problem(item(surveyor={"name": "Rao", "phone": "+91 98-765"}), T) is None)
check("item_problem surveyor not an object", O.item_problem(item(surveyor="Rao"), T)[0] == "surveyor")
check("item_problem phone 16", O.item_problem(item(surveyor={"name": "R", "phone": "1" * 16}), T)[0] == "surveyor")
check("item_problem stage 41", O.item_problem(item(stage="s" * 41), T)[0] == "stage")
check("item_problem stage 40", O.item_problem(item(stage="s" * 40), T) is None)
check("item_problem stage not text", O.item_problem(item(stage=3), T)[0] == "stage")
check("item_problem lengths", all(O.item_problem(item(**{k: "x" * (n + 1)}), T) == (k, O.item_problem(item(**{k: "x" * (n + 1)}), T)[1])
      and O.item_problem(item(**{k: "x" * (n + 1)}), T)[0] == k and O.item_problem(item(**{k: "x" * n}), T) is None
      for k, n in (("vehicle", 40), ("place", 200), ("claimNo", 60), ("insurer", 120), ("office", 120),
                   ("workshop", 120), ("policyNo", 60), ("driver", 80))))
check("item_problem mode 6", O.item_problem(item(mode=["a"] * 6), T)[0] == "mode")
check("item_problem mode entry 21", O.item_problem(item(mode=["a" * 21]), T)[0] == "mode")
check("item_problem mode empty entry", O.item_problem(item(mode=[" "]), T)[0] == "mode")
check("item_problem mode 5", O.item_problem(item(mode=["a"] * 5), T) is None)
check("item_problem docsPending 31", O.item_problem(item(docsPending=["a"] * 31), T)[0] == "docsPending")
check("item_problem docsPending entry 201", O.item_problem(item(docsPending=["a" * 201]), T)[0] == "docsPending")
check("item_problem docsPending not a list", O.item_problem(item(docsPending="RC"), T)[0] == "docsPending")
check("item_problem days", all(O.item_problem(item(**{k: "2026-13-01"}), T)[0] == k
                               for k in ("registeredOn", "accidentDay", "lastMailOn")))
check("item_problem links", O.item_problem(item(fileId=5), T)[0] == "fileId"
      and O.item_problem(item(folderId=["x"]), T)[0] == "folderId"
      and O.item_problem(item(fileId="not a drive id"), T) is None)
check("item_problem nextAction empty text", O.item_problem(item(nextAction={"text": " "}), T)[0] == "nextAction")
check("item_problem nextAction text 500", O.item_problem(item(nextAction={"text": "x" * 500}), T) is None)
check("item_problem nextAction due", O.item_problem(item(nextAction={"text": "x", "due": "nope"}), T)[0] == "nextAction")
check("item_problem grievance days", O.item_problem(item(nextAction={
    "text": "x", "grievance": {"token": "G", "filed": "2026-01-01", "replyDue": "bad"}}), T)[0] == "nextAction")
check("item_problem grievance token 61", O.item_problem(item(nextAction={
    "text": "x", "grievance": {"token": "t" * 61}}), T)[0] == "nextAction")
check("item_problem key order: first wrong key named",
      O.item_problem(item(place="p" * 201, amountClaimed="1"), T)[0] == "place")
check("item_problem strings are trimmed first", O.item_problem(item(trackerId=" TRK-1 ", toldOn=" 2026-11-02 "), T) is None)

# ---- judge: every fixture case, through the Python half
for c in TERMS["judge"]:
    ctx = dict(c["ctx"])
    ctx["exists"] = set(ctx["exists"])
    ctx["seen"] = set()
    got = O.judge(c["item"], ctx)
    want = c["expect"]
    check("judge %s: outcome" % c["name"], got["outcome"] == want["outcome"])
    check("judge %s: code" % c["name"], got["code"] == want.get("code"))
    check("judge %s: field" % c["name"], got["field"] == want.get("field"))
    check("judge %s: match" % c["name"], got["match"] == want.get("match"))
    check("judge %s: has a reason when refused" % c["name"], bool(got["reason"]) == (want["outcome"] == "refused"))
    check("judge %s: shape" % c["name"], set(got) == {"outcome", "code", "reason", "field", "match"})
    check("judge %s: seen grows only on added" % c["name"], (ctx["seen"] == {O.old_claim_id((c["item"] or {}).get("trackerId"))})
          == (want["outcome"] == "added"))
codes = {c["expect"].get("code") or c["expect"]["outcome"] for c in TERMS["judge"]}
check("fixture holds a case for every row",
      codes >= {"bad_record", "already", "not_open", "told_later", "accident_later",
                "same_claim_no", "added"})

# judge: reasons word for word
CTX = {"exists": set(), "seen": set(), "claims": [], "buses": [], "today": T}


def why(it, **over):
    return O.judge(it, dict(CTX, seen=set(), **over))["reason"]


check("reason row 1", why(item(trackerId="-")) == "trackerId: the tracker id must be 2 to 60 letters, digits, - or _")
check("reason row 1 not a record", why(None) == "this is not a claim record")
check("reason row 4", why(item(stage=" Settled ")) == "not open: the tracker has it as settled")
check("row 5 is gone: no told day is added, not refused", O.judge(item(toldOn=None), dict(CTX, seen=set()))["outcome"] == "added")
check("reason row 6", why(item(toldOn="2026-12-27")) == "the day the insurer was told is later than today")
check("reason row 7", why(item(accidentDay="2026-12-27")) == "the accident day is later than today")
check("reason row 3 is item_problem's", why(item(amountClaimed="1")) == "amountClaimed: the amount is whole rupees")
CL = [{"id": "cl-a1", "busId": "b-1", "claimNo": "CL/1", "accidentAt": O.day_ms("2026-03-10") - 19_800_000}]
check("reason row 8 with bus and day", why(item(claimNo=" cl/1 "), claims=CL, buses=BUSES) ==
      "claim number cl/1 is already on the claim for MP09ZZ1111, accident 10 Mar 2026")
check("reason row 8 no bus, no day", why(item(claimNo="Z9"), claims=[{"id": "cl-z", "claimNo": "z9"}]) ==
      "claim number Z9 is already on the claim for no bus, accident day not known")

# judge: the batch's own memory (row 2 "earlier in this batch")
seen = set()
c1 = O.judge(item(), dict(CTX, seen=seen))
c2 = O.judge(item(), dict(CTX, seen=seen))
check("judge: first is added", c1["outcome"] == "added" and seen == {"cl-old-TRK-100"})
check("judge: the same id again in the batch is already", c2["outcome"] == "already")
seen = set()
O.judge(item(stage="settled"), dict(CTX, seen=seen))
check("judge: a refused one is not remembered", seen == set()
      and O.judge(item(), dict(CTX, seen=seen))["outcome"] == "added")
check("judge: ids are trimmed before the lookup",
      O.judge(item(trackerId=" TRK-100 "), dict(CTX, seen=set(), exists={"cl-old-TRK-100"}))["outcome"] == "already")
check("judge: no seen in ctx is fine", O.judge(item(), {"exists": set(), "claims": [], "buses": [], "today": T})["outcome"] == "added")

# ---- build
ACTOR = {"id": "u-own", "role": "owner"}
NOW = 1_800_000_000_123
FULL = item(
    accidentDay="2026-10-30", registeredOn="2026-11-03", vehicle=" mp 09 zz 1111 ", place=" NH-3 ",
    claimNo=" NEW-1 ", insurer="Made Up Ins", office="Indore", workshop="Work Shop", policyNo="P-1",
    driver="A Driver", mode=["OD", " TP "], stage=" Survey ", docsPending=["RC copy", " FIR "],
    lastMailOn="2026-11-20", fileId="a" * 10, folderId="bad id",
    surveyor={"name": " Rao ", "phone": "+91 98 765"}, amountClaimed=45000,
    nextAction={"text": " Chase them ", "due": None,
                "grievance": {"token": "G1", "filed": "2026-12-01", "replyDue": "2027-01-05"}})
IST = 19_800_000
claim, note, off = O.build(FULL, ACTOR, NOW, BUSES)
check("build full: links_off", off == ["folder"])
check("build full: claim keys", list(claim) == [
    "id", "incidentId", "busId", "accidentAt", "place", "toldOtherWayAt", "toldHow", "toldOtherWayBy", "claimNo",
    "claimNoBy", "claimNoAt", "survey", "estimate", "before", "updatedAt", "_by", "_byRole", "_org", "_createdBy",
    "_createdRole"])
check("build full: id, incident, bus", (claim["id"], claim["incidentId"], claim["busId"]) ==
      ("cl-old-TRK-100", "old-TRK-100", "b-1"))
check("build full: accidentAt 00:00 IST", claim["accidentAt"] == O.day_ms("2026-10-30") - IST
      and O.iso_day(claim["accidentAt"]) == "2026-10-30" and O.fmt_date(claim["accidentAt"]) == "30 Oct 2026")
check("build full: place trimmed", claim["place"] == "NH-3")
check("build full: told", claim["toldOtherWayAt"] == O.day_ms("2026-11-02") - IST and claim["toldHow"] == "before"
      and claim["toldOtherWayBy"] is None)
check("build full: claim number", (claim["claimNo"], claim["claimNoBy"], claim["claimNoAt"]) == ("NEW-1", "u-own", NOW))
check("build full: survey", claim["survey"] == {"name": "Rao", "phone": "+91 98 765", "date": None, "by": "u-own", "at": NOW})
check("build full: estimate date is registeredOn", claim["estimate"] ==
      {"amount": 45000, "date": "2026-11-03", "by": "u-own", "at": NOW})
check("build full: before", claim["before"] == {
    "trackerId": "TRK-100", "vehicle": "mp 09 zz 1111", "reg": "MP09ZZ1111", "insurer": "Made Up Ins",
    "office": "Indore", "policyNo": "P-1", "driver": "A Driver", "workshop": "Work Shop", "mode": ["od", "tp"],
    "stage": "survey", "docsPending": ["RC copy", "FIR"], "lastMailOn": "2026-11-20", "accidentDay": "2026-10-30",
    "toldOn": "2026-11-02", "fileId": "a" * 10, "folderId": None, "by": "u-own", "at": NOW})
check("build full: standard stamps", (claim["updatedAt"], claim["_by"], claim["_byRole"], claim["_org"],
      claim["_createdBy"], claim["_createdRole"]) == (NOW, "u-own", "owner", "mahalaxmi", "u-own", "owner"))
check("build full: one time everywhere", {claim["updatedAt"], claim["before"]["at"], claim["claimNoAt"],
      claim["survey"]["at"], claim["estimate"]["at"], note["at"]} == {NOW})
check("build full: every by is the actor", {claim["before"]["by"], claim["claimNoBy"], claim["survey"]["by"],
      claim["estimate"]["by"], note["by"]} == {"u-own"})
check("build full: never on it", not any(k in claim for k in (
    "driverId", "photos", "attach", "toldRef", "paid", "approved", "closed", "closeLog", "notClaimSuggest")))
check("build full: note", note == {
    "id": "cn-old-TRK-100", "claimId": "cl-old-TRK-100", "incidentId": "old-TRK-100", "text": "Chase them",
    "lookAgain": "2027-01-05", "from": "before",
    "grievance": {"token": "G1", "filed": "2026-12-01", "replyDue": "2027-01-05"}, "by": "u-own", "at": NOW})
check("build full: note keys", list(note) == ["id", "claimId", "incidentId", "text", "lookAgain", "from",
                                               "grievance", "by", "at"])
check("build full: judged added", O.judge(FULL, dict(CTX, buses=BUSES))["outcome"] == "added")

# the due day wins over the grievance's reply day; no grievance leaves no key
_, n2, _ = O.build(item(nextAction={"text": "Call", "due": "2027-02-01",
                                    "grievance": {"token": "", "filed": None, "replyDue": "2027-01-05"}}),
                   ACTOR, NOW, [])
check("build note: due wins", n2["lookAgain"] == "2027-02-01" and n2["grievance"] == {
    "token": "", "filed": None, "replyDue": "2027-01-05"})
_, n3, _ = O.build(item(nextAction={"text": "Call"}), ACTOR, NOW, [])
check("build note: no due, no grievance", n3["lookAgain"] is None and "grievance" not in n3)

MIN = item()
claim, note, off = O.build(MIN, {"id": "u-own", "role": "owner"}, NOW, BUSES)
check("build minimal: no note, no links_off", note is None and off == [])
check("build minimal: keys", list(claim) == ["id", "incidentId", "place", "toldOtherWayAt", "toldHow",
      "toldOtherWayBy", "before", "updatedAt", "_by", "_byRole", "_org", "_createdBy", "_createdRole"])
check("build minimal: absent keys", not any(k in claim for k in ("busId", "accidentAt", "claimNo", "claimNoBy",
                                                                  "claimNoAt", "survey", "estimate")))
check("build minimal: place empty", claim["place"] == "")
check("build minimal: before", claim["before"] == {
    "trackerId": "TRK-100", "vehicle": "", "reg": None, "insurer": "", "office": "", "policyNo": "", "driver": "",
    "workshop": "", "mode": [], "stage": "survey", "docsPending": [], "lastMailOn": None, "accidentDay": None,
    "toldOn": "2026-11-02", "fileId": None, "folderId": None, "by": "u-own", "at": NOW})
_, _, off = O.build(item(fileId="x/y", folderId="b" * 10), ACTOR, NOW, [])
check("build: only the dropped link is reported", off == ["file"])
c, _, _ = O.build(item(vehicle="MP09ZZ5555", claimNo=""), ACTOR, NOW, BUSES)
check("build: reg is kept without a bus, empty claim number is none",
      c["before"]["reg"] == "MP09ZZ5555" and "busId" not in c and "claimNo" not in c)
c, _, _ = O.build(item(estimate=None, amountClaimed=0), ACTOR, NOW, [])
check("build: estimate date falls back to toldOn, zero is an amount", c["estimate"]["date"] == "2026-11-02"
      and c["estimate"]["amount"] == 0)
c, _, _ = O.build(item(toldOn=None, amountClaimed=900), ACTOR, NOW, [])
check("build: no told day is stored as null and the claim is still told, at the import's time",
      c["before"]["toldOn"] is None and c["toldOtherWayAt"] == NOW and c["toldHow"] == "before")
check("build: ...and its estimate still has a real day", O.is_day(c["estimate"]["date"]))
a, _, _ = O.build(item(), {"id": "u-sup", "role": "supervisor"}, NOW + 7, [])
check("build: stamps come from the arguments", a["_by"] == "u-sup" and a["_byRole"] == "supervisor"
      and a["updatedAt"] == NOW + 7 and a["before"]["by"] == "u-sup")

print("old claims rules: %s" % ("all ok" if not fails else "%d FAILED" % len(fails)))
sys.exit(1 if fails else 0)
