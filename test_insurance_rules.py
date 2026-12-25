#!/usr/bin/env python3
"""The insurance tracker's write rules, called directly: no server, no database.

insurance-tracker-contract.md §6, with every refusal matched word for word
against §2.2 (the frontend's quarantine shows these sentences to a person).
Three things this file exists to hold, each because getting it wrong is silent:

  * Who and when are the server's word. A policy's enteredBy and changedBy, a
    mark's by, a follow-up's by and at, a claim step's by and at and the
    claim's closeLog are written from the token and the server clock. A device
    that sends its own is corrected, never believed -- and a replay of the same
    write must not move them either.
  * A PDF never lands on a bus's Insurance paper, which every login draws as a
    picture, a driver's phone included. It goes on the policy record, which
    only the owner, the supervisor and the office receive.
  * A follow-up, once written, is never changed or deleted.
  * Only the owner marks a claim not claimed or takes that back; a supervisor
    suggests it (insurance-tracker-owner-answers.md §6).

Every check below was broken on purpose and seen to go red (the mutations are
listed in the build report). The F2 checks (a policy delete corrected to a term that is not there) were broken by
.superpowers/sdd/insurance-tracker-next-ui/mutantsR1.py, which takes the guard's `target` test out and runs this file.

    python3 test_insurance_rules.py
"""
import ast
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import claim_mail  # noqa: E402
import insurance_rules as R  # noqa: E402

fails = []
OWNER = {"id": "u-own", "role": "owner"}
SUP = {"id": "u-sup", "role": "supervisor"}
NOW = 1_800_000_000_000
LATER = NOW + 60_000
HEX = "0123456789abcdef0123456789abcdef"
PDF_URL = "https://files.example/" + HEX + ".pdf"

BAD_ID = "a policy record must be po-<bus>-<expiry>, off-<bus> or hand-<bus>"
BAD_PDF = "a policy holds at most one document, and only as this server's upload"
NOT_DELETED = "a policy is history: it is not deleted, only corrected"
OFF_WHY = "say why the bus is not on the road"
MARK_LONG = "the reason is at most 120 characters"
NOT_TOLD = "a follow-up goes on a claim the insurer has been told about"
NOTE_TEXT = "a follow-up must say what happened, in at most 500 characters"
STEPS_LATER = "a claim's steps are written once the insurer has been told"
PAPER_PDF = "a paper's photo is a picture; a PDF goes on the policy"


def check(name, cond):
    print(("  ok  " if cond else " FAIL ") + name)
    if not cond:
        fails.append(name)


def reader(rows):
    """`read(store, id)` over a dict keyed (store, id), as the server's _store_row is."""
    return lambda s, i: rows.get((s, i))


NOTHING = reader({})


def policy(bus="B1", expiry="2027-03-31", **kw):
    d = {"id": "po-%s-%s" % (bus, expiry), "kind": "policy", "busId": bus, "number": "AB12/34",
         "expiry": expiry, "start": "2026-04-01", "premium": 42000, "idv": 1500000, "cover": "comp", "pdf": []}
    d.update(kw)
    return d


def gp(data, old=None, actor=OWNER, read=NOTHING, now=NOW, rid=None):
    return R.guard_policy(rid or data["id"], data, actor, old or {}, read, now)


def mark(kind, bus="B1", **kw):
    d = {"id": "%s-%s" % (kind, bus), "kind": kind, "busId": bus}
    d.update(kw)
    return d


def policy_refused(name, data, want, rid=None, old=None, read=NOTHING):
    got = gp(data, old=old, read=read, rid=rid)
    check("%s -> %r" % (name, want), got == want)


# ------------------------------------------------------------------ the seam B1 wires
print("The constants sync_server reads (backend slices, B2's signatures)")
check("STORES", R.STORES == ("policies", "claimnotes"))
check("MERGE_REFUSE_POLICIES", R.MERGE_REFUSE_POLICIES == ("number", "start", "premium", "idv", "cover"))
check("REPLAY_STAMPED", R.REPLAY_STAMPED == {
    "policies": ("numberKey", "enteredBy", "enteredAt", "changedBy", "changedAt", "by", "at"),
    "claimnotes": ("by", "at")})
check("CLAIM_REPLAY_EXTRA", R.CLAIM_REPLAY_EXTRA == ("closeLog", "suggestLog"))
check("OFF_REASONS", R.OFF_REASONS == ("sold", "scrapped", "duplicate", "notours", "other"))
check("COVERS", R.COVERS == ("comp", "tp"))
check("RUPEES_MAX", R.RUPEES_MAX == 100_000_000)

# The module is imported by sync_server at start-up, so it must not import sync_server back, and it carries no
# dependency the server does not already have: the standard library, claim_mail (for norm_policy) and v2_perms (who
# may mark a claim not claimed), nothing else.
with open(os.path.join(HERE, "insurance_rules.py"), encoding="utf-8") as f:
    tree = ast.parse(f.read())
imported = set()
for node in ast.walk(tree):
    if isinstance(node, ast.Import):
        imported |= {a.name.split(".")[0] for a in node.names}
    elif isinstance(node, ast.ImportFrom):
        imported.add((node.module or "").split(".")[0])
foreign = sorted(m for m in imported if m not in sys.stdlib_module_names and m not in ("claim_mail", "v2_perms"))
check("imports only the standard library, claim_mail and v2_perms (got %s)" % foreign, not foreign)
check("never imports sync_server", "sync_server" not in imported)

print("\nis_day and is_rupees")
check("2024-02-29 is a day", R.is_day("2024-02-29"))
check("2023-02-29 is not", not R.is_day("2023-02-29"))
check("2026-02-30 is not", not R.is_day("2026-02-30"))
check("2026-1-05 is not (YYYY-MM-DD only)", not R.is_day("2026-1-05"))
check("a trailing newline is not", not R.is_day("2026-01-05\n"))
check("other scripts' digits are not", not R.is_day("２０２６-01-05"))
check("a number is not", not R.is_day(20260105))
check("0 and RUPEES_MAX are rupees", R.is_rupees(0) and R.is_rupees(R.RUPEES_MAX))
check("RUPEES_MAX + 1 is not", not R.is_rupees(R.RUPEES_MAX + 1))
check("-1 is not", not R.is_rupees(-1))
check("True is not (a bool is an int in Python)", not R.is_rupees(True))
check("'5000' is not", not R.is_rupees("5000"))
check("5000.0 is not", not R.is_rupees(5000.0))

# ------------------------------------------------------------------ 1. policy stamps
print("\n1. A policy: the server's stamps, over whatever the body said")
d = policy(number=" ab 12 / 34 ", numberKey="FORGED", enteredBy="u-someone", enteredAt=1,
           changedBy="u-someone", changedAt=2)
check("a new policy is accepted", gp(d) is None)
check("numberKey is written: ' ab 12 / 34 ' -> 'AB12/34'", d.get("numberKey") == "AB12/34")
check("enteredBy is the token's login, not the forged one", d.get("enteredBy") == "u-own")
check("enteredAt is the server's clock, not the forged one", d.get("enteredAt") == NOW)
check("a first write has no changedBy/changedAt, forged or not", "changedBy" not in d and "changedAt" not in d)
first = dict(d)

d = policy(number=" ab 12 / 34 ", premium=45000, enteredBy="u-someone", enteredAt=5)
check("a second write with a changed premium is accepted", gp(d, old=first, actor=SUP, now=LATER) is None)
check("...changedBy is the second writer", d.get("changedBy") == "u-sup")
check("...changedAt is the server's clock at the second write", d.get("changedAt") == LATER)
check("...enteredBy/enteredAt are carried from the first write", d.get("enteredBy") == "u-own"
      and d.get("enteredAt") == NOW)
second = dict(d)

d = policy(number=" ab 12 / 34 ", premium=45000, enteredBy="u-x", enteredAt=7, changedBy="u-x", changedAt=8)
check("an unchanged write is accepted", gp(d, old=second, actor=OWNER, now=LATER + 1) is None)
check("...carries changedBy/changedAt", d.get("changedBy") == "u-sup" and d.get("changedAt") == LATER)
check("...carries enteredBy/enteredAt", d.get("enteredBy") == "u-own" and d.get("enteredAt") == NOW)

d = policy(number=" ab 12 / 34 ", changedBy="u-x", changedAt=8)
check("an unchanged write onto a never-changed record keeps it never-changed",
      gp(d, old=first, actor=SUP, now=LATER) is None and "changedBy" not in d and "changedAt" not in d)

d = policy(pdf=[PDF_URL])
check("a PDF added is a change", gp(d, old=first, actor=SUP, now=LATER) is None and d.get("changedBy") == "u-sup")
d = policy(number=" ab 12 / 34 ")
del d["pdf"]
check("a body that leaves pdf out is no change (the merge carries the stored one)",
      gp(d, old=first, actor=SUP, now=LATER) is None and "changedBy" not in d)

stored = {("policies", "po-B1-2027-03-31"): second}
d = policy(expiry="2027-04-30", correctedFrom="po-B1-2027-03-31", how="correct", enteredBy="u-x", enteredAt=9)
check("a correction (new id, correctedFrom) is accepted", gp(d, actor=SUP, read=reader(stored), now=LATER + 5) is None)
check("...takes enteredBy/enteredAt from correctedFrom's stored record, through read",
      d.get("enteredBy") == "u-own" and d.get("enteredAt") == NOW)
check("...and is a change by the corrector", d.get("changedBy") == "u-sup" and d.get("changedAt") == LATER + 5)
d = policy(expiry="2027-04-30", correctedFrom="po-B1-2027-03-31")
check("a correction whose old record is not on the server is stamped as a first write",
      gp(d, actor=SUP, now=LATER) is None and d.get("enteredBy") == "u-sup" and d.get("enteredAt") == LATER
      and "changedBy" not in d)

# ------------------------------------------------------------------ 2. policy refusals
print("\n2. A policy: each refusal, word for word")
policy_refused("an id that is not po-/off-/hand-", policy(), BAD_ID, rid="pol-B1-2027-03-31")
policy_refused("an id for another bus", policy(), BAD_ID, rid="po-B2-2027-03-31")
policy_refused("kind disagreeing with the id", policy(kind="off"), BAD_ID)
policy_refused("no busId", policy(busId=""), BAD_ID, rid="po--2027-03-31")
policy_refused("the id's expiry disagreeing with the body's", policy(expiry="2027-04-30"), BAD_ID,
               rid="po-B1-2027-03-31")
policy_refused("an empty number", policy(number="   "), "a policy must have its number")
policy_refused("no number at all", policy(number=None), "a policy must have its number")
policy_refused("a 61-character number", policy(number="A" * 61), "a policy number is at most 60 characters")
check("a 60-character number is accepted", gp(policy(number="A" * 60)) is None)
policy_refused("expiry 2026-02-30", policy(expiry="2026-02-30", start=None),
               "a policy must have the date it runs out, as YYYY-MM-DD")
policy_refused("start 01/04/2026", policy(start="01/04/2026"), "a policy's start must be a date, as YYYY-MM-DD")
policy_refused("start after expiry", policy(start="2027-04-01"), "a policy cannot start after it runs out")
check("start on the expiry day is accepted", gp(policy(start="2027-03-31")) is None)
check("start not known (null) is accepted", gp(policy(start=None)) is None)
policy_refused("premium '5000'", policy(premium="5000"), "premium and IDV are whole rupees")
policy_refused("premium True", policy(premium=True), "premium and IDV are whole rupees")
policy_refused("idv 1.5 lakh as 150000.5", policy(idv=150000.5), "premium and IDV are whole rupees")
policy_refused("idv over RUPEES_MAX", policy(idv=R.RUPEES_MAX + 1), "premium and IDV are whole rupees")
check("premium and idv not known (null) are accepted", gp(policy(premium=None, idv=None)) is None)
policy_refused("cover 'full'", policy(cover="full"), "cover is comp, tp or not known")
check("cover tp and cover not known are accepted", gp(policy(cover="tp")) is None and gp(policy(cover=None)) is None)
policy_refused("two PDFs", policy(pdf=[PDF_URL, PDF_URL]), BAD_PDF)
policy_refused("a data: PDF", policy(pdf=["data:application/pdf;base64,JVBERi0xLjQK"]), BAD_PDF)
# CHANGED ON PURPOSE, the owner's answers (15 Dec 2026), section 3: a picture goes on the policy record too. It was refused
# here while the form had begun to send it, so a policy saved with a photo never landed.
for _ext in ("jpg", "png"):
    check("one uploaded picture is accepted (.%s)" % _ext, gp(policy(pdf=["https://files.example/" + HEX + "." + _ext])) is None)
policy_refused("a picture not named as this server names an upload", policy(pdf=["https://x/a.jpg"]), BAD_PDF)
policy_refused("a picture's bytes", policy(pdf=["data:image/jpeg;base64,/9j/4AAQ"]), BAD_PDF)
policy_refused("a type /upload never gives", policy(pdf=["https://files.example/" + HEX + ".svg"]), BAD_PDF)
policy_refused("a picture and a PDF together", policy(pdf=[PDF_URL, "https://files.example/" + HEX + ".jpg"]), BAD_PDF)
policy_refused("a PDF not named as this server names an upload", policy(pdf=["https://x/policy.pdf"]), BAD_PDF)
policy_refused("pdf as a bare string, not a list of one", policy(pdf=PDF_URL), BAD_PDF)
check("one upload PDF is accepted", gp(policy(pdf=[PDF_URL])) is None)
policy_refused("renews that is not a po- id", policy(renews="B1-2026-03-31"), BAD_ID)
check("renews a po- id is accepted", gp(policy(renews="po-B1-2026-03-31")) is None)

tomb = {"id": "po-B1-2027-03-31", "kind": "policy", "busId": "B1", "_deleted": True}
policy_refused("a delete without correctedTo", dict(tomb), NOT_DELETED)
policy_refused("a delete whose correctedTo is another bus", dict(tomb, correctedTo="po-B2-2027-04-30"), NOT_DELETED)
policy_refused("a delete whose correctedTo is itself", dict(tomb, correctedTo="po-B1-2027-03-31"), NOT_DELETED)
# CHANGED ON PURPOSE (v2 stage-5 review F2, task R1): a well-formed correctedTo is no longer enough, the term it names must
# be there. This check's fixture now holds the replacement; it was `gp(...)` over nothing. The refusals above are as they were.
NEXT = policy(expiry="2027-04-30")
HOLDS_NEXT = reader({("policies", NEXT["id"]): NEXT})
check("a delete corrected to another term of the same bus is accepted",
      gp(dict(tomb, correctedTo="po-B1-2027-04-30"), read=HOLDS_NEXT) is None)
# F2: the reviewer pushed {_deleted, correctedTo: po-bus-1-2099-01-01} and the stored policy became a tombstone, number,
# premium and PDF gone. Each check below goes red with the guard's `target` lines taken out (task-R1 mutants).
GONE = "a policy is history: it is corrected to a term that is on this bus, not to one that is not"
policy_refused("a delete corrected to a term that is not there", dict(tomb, correctedTo="po-B1-2099-01-01"), GONE)
policy_refused("a delete corrected to a term that is only a tombstone",
               dict(tomb, correctedTo="po-B1-2027-04-30"), GONE,
               read=reader({("policies", NEXT["id"]): dict(NEXT, _deleted=True)}))
policy_refused("a delete corrected to a term whose record is another bus's",
               dict(tomb, correctedTo="po-B1-2027-04-30"), GONE,
               read=reader({("policies", NEXT["id"]): policy(bus="B2", expiry="2027-04-30")}))
policy_refused("a delete corrected to a mark, not a term",
               dict(tomb, correctedTo="po-B1-2027-04-30"), GONE,
               read=reader({("policies", NEXT["id"]): mark("off")}))

# ------------------------------------------------------------------ 3. marks
print("\n3. The two marks: not on the road, renewal in hand")
policy_refused("off, on, without a reason", mark("off", on=True), OFF_WHY)
policy_refused("off, on, with a reason not in the five", mark("off", on=True, reason="lost"), OFF_WHY)
policy_refused("off, reason other, without otherWhy", mark("off", on=True, reason="other"), OFF_WHY)
policy_refused("off, reason other, otherWhy blank", mark("off", on=True, reason="other", otherWhy="  "), OFF_WHY)
policy_refused("off, otherWhy 121 characters", mark("off", on=True, reason="other", otherWhy="w" * 121), MARK_LONG)
check("off, otherWhy 120 characters, is accepted", gp(mark("off", on=True, reason="other", otherWhy="w" * 120)) is None)
policy_refused("off, on not a boolean", mark("off", on="yes", reason="sold"), "a mark is on or off")
policy_refused("hand, on missing", mark("hand", note="agent has it"), "a mark is on or off")
policy_refused("hand, a 121-character note", mark("hand", on=True, note="n" * 121), MARK_LONG)
policy_refused("an off mark for another bus's id", mark("off", on=True, reason="sold"), BAD_ID, rid="off-B2")
policy_refused("an off mark deleted", mark("off", _deleted=True), "a mark is cleared, not deleted")
policy_refused("a hand mark deleted", mark("hand", _deleted=True), "a mark is cleared, not deleted")

d = mark("off", on=True, reason="sold", by="u-someone", at=1)
check("off on, sold: accepted", gp(d) is None)
check("...by/at stamped from the token and the clock", d.get("by") == "u-own" and d.get("at") == NOW)
off1 = dict(d)
d = mark("off", on=True, reason="sold", by="u-x", at=2)
check("the same mark written again carries by/at", gp(d, old=off1, actor=SUP, now=LATER) is None
      and d.get("by") == "u-own" and d.get("at") == NOW)
d = mark("off", on=True, reason="scrapped")
check("a changed reason is restamped", gp(d, old=off1, actor=SUP, now=LATER) is None
      and d.get("by") == "u-sup" and d.get("at") == LATER)
d = mark("off", on=False, reason="sold")
check("back on the road is restamped", gp(d, old=off1, actor=SUP, now=LATER) is None
      and d.get("by") == "u-sup" and d.get("at") == LATER)
d = mark("hand", on=True, note="agent has it", by="u-x", at=3)
check("hand on: accepted and stamped", gp(d) is None and d.get("by") == "u-own" and d.get("at") == NOW)
hand1 = dict(d)
d = mark("hand", on=True, note="agent has it")
check("the same hand mark again carries by/at", gp(d, old=hand1, actor=SUP, now=LATER) is None
      and d.get("by") == "u-own" and d.get("at") == NOW)
d = mark("hand", on=True, note="cheque given")
check("a changed note is restamped", gp(d, old=hand1, actor=SUP, now=LATER) is None and d.get("by") == "u-sup")

# ------------------------------------------------------------------ 4. follow-ups
print("\n4. Follow-ups: on a told claim, stamped by the server, never changed")
TOLD = {"id": "cl-I1", "incidentId": "I1", "toldOtherWayAt": NOW - 1000, "toldHow": "phone"}
SENT = {"id": "cl-I2", "incidentId": "I2", "sentAt": NOW - 1000}
DRAFT = {"id": "cl-I3", "incidentId": "I3", "busId": "B1"}
GONE = {"id": "cl-I4", "incidentId": "I4", "toldOtherWayAt": NOW - 1000, "_deleted": True}
CLAIMS = reader({("claims", c["id"]): c for c in (TOLD, SENT, DRAFT, GONE)})


def note(inc="I1", rid="cn-dev42abc", **kw):
    d = {"id": rid, "claimId": "cl-" + inc, "incidentId": inc, "text": "Surveyor came; says two weeks.",
         "lookAgain": "2027-01-10"}
    d.update(kw)
    return d


def gn(data, old=None, actor=OWNER, now=NOW):
    return R.guard_claimnote(data["id"], data, actor, old or {}, CLAIMS, now)


d = note(by="u-someone", at=1)
check("a new note on a told claim is accepted", gn(d) is None)
check("...by is the token's login, not the forged one", d.get("by") == "u-own")
check("...at is the server's clock, not the forged one", d.get("at") == NOW)
check("a new note on a sent claim is accepted", gn(note(inc="I2")) is None)
check("a note on a draft claim -> %r" % NOT_TOLD, gn(note(inc="I3")) == NOT_TOLD)
check("a note on a claim not on the server -> %r" % NOT_TOLD, gn(note(inc="I9")) == NOT_TOLD)
check("a note on a deleted claim -> %r" % NOT_TOLD, gn(note(inc="I4")) == NOT_TOLD)
landed = note(by="u-own", at=NOW)
check("an edit of a stored note -> 'a follow-up cannot be changed once written'",
      gn(note(text="Actually three weeks."), old=landed) == "a follow-up cannot be changed once written")
check("a stored note with only lookAgain moved is still an edit",
      gn(note(lookAgain="2027-02-01"), old=landed) == "a follow-up cannot be changed once written")
check("a delete of a stored note -> 'a follow-up cannot be deleted'",
      gn(dict(landed, _deleted=True), old=landed) == "a follow-up cannot be deleted")
check("a delete with nothing stored -> 'a follow-up cannot be deleted'",
      gn(note(_deleted=True)) == "a follow-up cannot be deleted")
check("501 characters -> %r" % NOTE_TEXT, gn(note(text="t" * 501)) == NOTE_TEXT)
check("blank text -> %r" % NOTE_TEXT, gn(note(text="  \n ")) == NOTE_TEXT)
check("500 characters, line breaks kept, is accepted", gn(note(text="t" * 250 + "\n" + "t" * 249)) is None)
check("lookAgain 2027-02-30 -> 'look again on must be a date, as YYYY-MM-DD'",
      gn(note(lookAgain="2027-02-30")) == "look again on must be a date, as YYYY-MM-DD")
check("lookAgain 'next week' is refused the same way",
      gn(note(lookAgain="next week")) == "look again on must be a date, as YYYY-MM-DD")
check("lookAgain not set is accepted", gn(note(lookAgain=None)) is None)
SHAPE = "a follow-up must be cn-<id> on a claim"
check("an id with 5 characters after cn- -> %r" % SHAPE, gn(note(rid="cn-abcde")) == SHAPE)
check("an id with 64 after cn- is accepted", gn(note(rid="cn-" + "a" * 64)) is None)
check("an id with 65 after cn- is refused", gn(note(rid="cn-" + "a" * 65)) == SHAPE)
check("an id with a space is refused", gn(note(rid="cn-abc def")) == SHAPE)
check("an id with a trailing newline is refused", gn(note(rid="cn-abcdef\n")) == SHAPE)
check("claimId disagreeing with incidentId is refused", gn(note(claimId="cl-I2")) == SHAPE)

# ------------------------------------------------------------------ 5. claims
print("\n5. A claim's tracking: steps once told, closing and reopening, closeLog")


def gc(data, old, told, actor=OWNER, now=NOW):
    return R.guard_claim_tracking(data, actor, old, told, now)


survey = {"name": "R Kumar", "phone": "+91 98000-00000", "date": "2026-12-20"}
check("a step on a claim not told -> %r" % STEPS_LATER, gc({"survey": dict(survey)}, DRAFT, False) == STEPS_LATER)
check("a step left null on a claim not told is no step", gc({"survey": None}, DRAFT, False) is None)

for step, val, want in [
        ("survey", {"phone": "98000"}, "survey: "),
        ("survey", dict(survey, phone="call 98000"), "survey: "),
        ("survey", dict(survey, name="n" * 81), "survey: "),
        ("estimate", {"date": "2026-12-21"}, "estimate: the amount is whole rupees"),
        ("estimate", {"amount": "50000", "date": "2026-12-21"}, "estimate: the amount is whole rupees"),
        ("estimate", {"amount": 50000}, "estimate: "),
        ("approved", {"date": "2026-12-22"}, "approved: the amount is whole rupees"),
        ("approved", {"amount": 40000}, "approved: "),
        ("approved", {"amount": 40000, "date": "2026-12-22", "note": "x" * 201}, "approved: "),
        ("paid", {"how": "us", "date": "2027-01-05"}, "paid: the amount is whole rupees"),
        ("paid", {"how": "cashless", "amount": None, "date": "2027-01-05"}, "paid: "),
        ("paid", {"how": "us", "amount": 40000}, "paid: "),
        ("paid", {"how": "cheque", "amount": 40000, "date": "2027-01-05"}, "paid: "),
        ("paid", {"how": "us", "amount": 40000, "date": "2027-01-05", "ref": "r" * 61}, "paid: ")]:
    got = gc({step: val}, TOLD, True)
    exact = not want.endswith(": ")
    check("%s %s -> %s" % (step, sorted(val), want if exact else "refused by name"),
          got == want if exact else (isinstance(got, str) and got.startswith(want)))

d = {"survey": dict(survey, by="u-someone", at=1)}
check("a step on a told claim is accepted", gc(d, TOLD, True) is None)
check("...stamped by/at over the forged ones", d["survey"].get("by") == "u-own" and d["survey"].get("at") == NOW)
told_surveyed = dict(TOLD, survey=d["survey"])
d = {"survey": dict(survey, by="u-x", at=2)}
check("the same step pushed back carries the stored by/at", gc(d, told_surveyed, True, SUP, LATER) is None
      and d["survey"].get("by") == "u-own" and d["survey"].get("at") == NOW)
d = {"survey": dict(survey, date="2026-12-23")}
check("a step whose own fields changed is restamped", gc(d, told_surveyed, True, SUP, LATER) is None
      and d["survey"].get("by") == "u-sup" and d["survey"].get("at") == LATER)
d = {"paid": {"how": "cashless", "garage": "City Motors", "amount": None, "date": "2027-01-05"}}
check("paid cashless with the garage and no amount is accepted", gc(d, TOLD, True) is None)

settle = {"how": "settled", "date": "2027-01-06", "why": ""}
check("settled without paid -> 'write what was paid before settling'",
      gc({"closed": dict(settle)}, TOLD, True) == "write what was paid before settling")
paid_claim = dict(TOLD, paid={"how": "us", "amount": 40000, "date": "2027-01-05", "ref": "", "by": "u-own", "at": NOW})
check("settled with paid stored is accepted", gc({"closed": dict(settle)}, paid_claim, True) is None)
check("settled with paid in the same write is accepted",
      gc({"closed": dict(settle), "paid": {"how": "us", "amount": 1, "date": "2027-01-05"}}, TOLD, True) is None)
check("rejected without why -> 'say why'",
      gc({"closed": {"how": "rejected", "date": "2027-01-06", "why": ""}}, TOLD, True) == "say why")
got = gc({"closed": {"how": "rejected", "date": None, "why": "not covered"}}, TOLD, True)
check("rejected without a date -> refused by name (closed: ...)", isinstance(got, str) and got.startswith("closed: "))
check("withdrawn without why -> 'say why'", gc({"closed": {"how": "withdrawn", "date": None}}, TOLD, True) == "say why")
check("closed as a bare word, not a close -> refused by name",
      gc({"closed": "settled"}, TOLD, True) == "closed: this is not a step")
check("closed with a how not in the four -> refused by name",
      gc({"closed": {"how": "lost", "why": "x"}}, TOLD, True) == "closed: settled, rejected, withdrawn or not claimed")

d = {"closed": {"how": "withdrawn", "date": "2027-01-06", "why": "repaired ourselves", "by": "u-x", "at": 3},
     "closeLog": [{"what": "close", "how": "settled", "by": "u-x", "at": 3}]}
check("a close on a told claim is accepted", gc(d, TOLD, True) is None)
check("...closed.by/at stamped", d["closed"].get("by") == "u-own" and d["closed"].get("at") == NOW)
check("...appends exactly one closeLog entry, the forged one gone",
      d.get("closeLog") == [{"what": "close", "how": "withdrawn", "date": "2027-01-06", "why": "repaired ourselves",
                             "by": "u-own", "at": NOW}])
closed = dict(TOLD, closed=d["closed"], closeLog=d["closeLog"])
d = {"closed": {"how": "withdrawn", "date": "2027-01-06", "why": "repaired ourselves", "by": "u-x", "at": 4}}
check("the same close replayed is accepted", gc(d, closed, True, SUP, LATER) is None)
check("...appends nothing", d.get("closeLog") == closed["closeLog"])
check("...and carries closed.by/at", d["closed"].get("by") == "u-own" and d["closed"].get("at") == NOW)
d = {"closed": None}
check("a reopen is accepted", gc(d, closed, True, SUP, LATER) is None)
check("...appends {what: reopen, how: withdrawn, by, at}", d.get("closeLog") == closed["closeLog"] + [
    {"what": "reopen", "how": "withdrawn", "by": "u-sup", "at": LATER}])
d = {"closed": {"how": "rejected", "date": "2027-01-07", "why": "late intimation"}}
check("closing another way -> 'reopen the claim before closing it another way'",
      gc(d, closed, True) == "reopen the claim before closing it another way")
d = {"survey": dict(survey)}
check("a step on a closed claim still lands (not frozen)", gc(d, closed, True) is None)

d = {"closed": {"how": "notclaimed", "date": None, "why": "below the excess"}}
check("not claimed on a draft is accepted", gc(d, DRAFT, False) is None)
check("...and logged as a close",
      [(e.get("what"), e.get("how")) for e in d.get("closeLog") or []] == [("close", "notclaimed")])
check("not claimed without why -> 'say why'",
      gc({"closed": {"how": "notclaimed", "date": None, "why": " "}}, DRAFT, False) == "say why")
check("withdrawn on a draft -> %r" % STEPS_LATER,
      gc({"closed": {"how": "withdrawn", "why": "x"}}, DRAFT, False) == STEPS_LATER)
check("not claimed on a told claim -> 'a claim already told cannot be marked not claimed; withdraw it'",
      gc({"closed": {"how": "notclaimed", "why": "x"}}, TOLD, True)
      == "a claim already told cannot be marked not claimed; withdraw it")
notclaimed = dict(DRAFT, closed={"how": "notclaimed", "date": None, "why": "below the excess", "by": "u-own",
                                 "at": NOW},
                  closeLog=[{"what": "close", "how": "notclaimed", "date": None, "why": "below the excess",
                             "by": "u-own", "at": NOW}])
check("told now on a not-claimed claim -> 'reopen the claim first'",
      gc({"toldOtherWayAt": LATER, "toldHow": "phone"}, notclaimed, True) == "reopen the claim first")
d = {"closed": None}
check("a not-claimed claim reopened by the owner is accepted", gc(d, notclaimed, False, OWNER, LATER) is None
      and [e.get("what") for e in d.get("closeLog")] == ["close", "reopen"])

print("\n5b. Not claiming: the owner's to mark, a supervisor's to suggest (owner's answer 7)")
OWNER_MARKS = "only the owner can mark a claim not claimed; suggest it instead"
OWNER_REOPENS = "only the owner can reopen a claim marked not claimed"
OFFICE = {"id": "u-off", "role": "office"}
nc = {"how": "notclaimed", "date": None, "why": "below the excess"}
for who in (SUP, OFFICE):
    d = {"closed": dict(nc)}
    check("not claimed by a %s -> %r" % (who["role"], OWNER_MARKS), gc(d, DRAFT, False, who) == OWNER_MARKS)
    check("  ...and the refused write is as it came, unstamped and unlogged", d == {"closed": nc})
    check("  ...reopening one -> %r" % OWNER_REOPENS, gc({"closed": None}, notclaimed, False, who) == OWNER_REOPENS)
check("a supervisor changing why the owner is not claiming is refused too",
      gc({"closed": dict(nc, why="my reason")}, notclaimed, False, SUP) == OWNER_MARKS)
check("a supervisor closing a not-claimed claim another way is refused as the reopen it is",
      gc({"closed": {"how": "withdrawn", "why": "x"}}, notclaimed, False, SUP) == OWNER_REOPENS)
d = {"closed": dict(nc, by="u-x", at=1), "note": "a draft edit"}
check("a supervisor's other edit, carrying the owner's mark unchanged, is accepted",
      gc(d, notclaimed, False, SUP, LATER) is None and d["closed"].get("by") == "u-own" and d["closed"].get("at") == NOW)
check("...and so is one that leaves the mark out (the merge carries it)", gc({"note": "x"}, notclaimed, False, SUP) is None)
check("a supervisor still closes a told claim", gc({"closed": {"how": "withdrawn", "why": "x"}}, TOLD, True, SUP) is None)

d = {"notClaimSuggest": {"why": "Cheaper to repair", "by": "u-forged", "at": 1, "name": "Somebody"}}
check("a supervisor's suggestion is accepted", gc(d, DRAFT, False, SUP) is None)
check("...by and at are the server's, and nothing else the body brought is kept",
      d["notClaimSuggest"] == {"why": "Cheaper to repair", "by": "u-sup", "at": NOW})
suggested = dict(DRAFT, notClaimSuggest=d["notClaimSuggest"])
d = {"notClaimSuggest": {"why": "Cheaper to repair", "by": "u-x", "at": 2}}
check("the same suggestion pushed back keeps who and when", gc(d, suggested, False, OWNER, LATER) is None
      and d["notClaimSuggest"] == suggested["notClaimSuggest"])
d = {"notClaimSuggest": {"why": "Below the excess"}}
check("a changed reason is restamped", gc(d, suggested, False, OWNER, LATER) is None
      and d["notClaimSuggest"] == {"why": "Below the excess", "by": "u-own", "at": LATER})
for who in (SUP, OWNER):
    d = {"notClaimSuggest": None}
    check("a %s withdraws it" % who["role"], gc(d, suggested, False, who) is None and d["notClaimSuggest"] is None)
check("the owner suggests too", gc({"notClaimSuggest": {"why": "x"}}, DRAFT, False, OWNER) is None)
WHO = "only the owner or the supervisor can suggest not claiming"
check("any other login -> %r" % WHO, gc({"notClaimSuggest": {"why": "x"}}, DRAFT, False, OFFICE) == WHO
      and gc({"notClaimSuggest": None}, suggested, False, OFFICE) == WHO)
for bad in ({}, {"why": "  "}, {"why": 5}, "not worth it"):
    check("a suggestion of %r -> 'say why'" % (bad,), gc({"notClaimSuggest": bad}, DRAFT, False, SUP) == "say why")
check("a 301-character reason is refused", gc({"notClaimSuggest": {"why": "w" * 301}}, DRAFT, False, SUP)
      == "the reason is at most 300 characters")
check("a suggestion written before the claim was told still lands (kept for history)",
      gc({"notClaimSuggest": {"why": "x"}}, TOLD, True, SUP) is None)
d = {"closed": dict(nc)}
check("the owner marking it leaves the suggestion to the merge, which keeps it",
      gc(d, suggested, False, OWNER) is None and "notClaimSuggest" not in d)

d = {"notClaimSuggest": {"why": "Cheaper to repair"}, "suggestLog": [{"what": "clear", "by": "u-forged", "at": 1}]}
check("suggesting and clearing are logged by the server, over whatever log the body brought", gc(d, DRAFT, False, SUP) is None
      and d["suggestLog"] == [{"what": "suggest", "why": "Cheaper to repair", "by": "u-sup", "at": NOW}])

print("\n5c. An old copy of the claim, pushed back whole with something else changed on it")
MARK = {"how": "notclaimed", "date": None, "why": "below the excess"}
SUP2 = {"id": "u-sup2", "role": "supervisor"}


def step(was, who, at, **change):
    """The claim after `who` has written `change` on the current copy of it."""
    d = dict(was, **change)
    assert gc(d, was, False, who, at) is None
    return dict(was, **d)


s1 = step(DRAFT, SUP, NOW, notClaimSuggest={"why": "Cheaper to repair"})
s2 = step(s1, OWNER, NOW + 10, notClaimSuggest=None)                        # "Claim it", or withdrawn
m1 = step(s1, OWNER, NOW + 10, closed=dict(MARK))                           # marked not claimed
m2 = step(m1, OWNER, NOW + 20, closed=None, notClaimSuggest=None)           # and reopened, which clears both
s3 = step(s2, SUP, NOW + 30, notClaimSuggest={"why": "A scratch"})
m3 = step(m2, OWNER, NOW + 30, closed=dict(MARK, why="no third party"))


def old_copy(copy, now_is, who=SUP, **change):
    """(refusal, the close and the suggestion left) of `copy`, changed only in its note, pushed over `now_is`."""
    d = dict(copy, **dict({"note": "a surveyor's name"}, **change))
    why = gc(d, now_is, False, who, LATER)
    return why, d.get("closed"), d.get("notClaimSuggest"), d.get("note"), d.get("suggestLog"), d.get("closeLog")


def stands(now_is):
    return None, now_is.get("closed"), now_is.get("notClaimSuggest"), "a surveyor's name", now_is.get("suggestLog"), now_is.get("closeLog")


for name, copy, now_is in (
        ("a suggestion cleared since stays cleared", s1, s2),
        ("...and so it does when the owner marked the claim and reopened it", s1, m2),
        ("...one cleared and then made again in other words is the new one", s1, s3),
        ("a claim reopened since is not marked not claimed again", m1, m2),
        ("...nor is the new reason of one marked again put back to the old", m1, m3),
        ("a claim marked since is not reopened by a copy from before it was", m2, m3),
        ("...nor is a suggestion made since cleared by a copy from before it", s2, s3)):
    for who in (SUP, OWNER):
        got = old_copy(copy, now_is, who)
        check("%s (the %s's copy), and the other edit lands" % (name, who["role"]), got == stands(now_is))
check("the same copies with the claim as they have it: nothing moves",
      all(old_copy(x, x) == stands(x) for x in (s1, s2, m1, m2, s3, m3)))

# The device that suggested, or marked, sends it again: its answer was lost, so it never had the server's stamp or log.
unsent = dict(DRAFT, notClaimSuggest={"why": "Cheaper to repair"})
check("a suggestion sent again after its answer was lost, and cleared meanwhile, stays cleared", old_copy(unsent, s2) == stands(s2))
unsent = dict(s1, closed=dict(MARK))
check("...and a mark sent again after the claim was reopened does not mark it again", old_copy(unsent, m2, OWNER) == stands(m2))

for name, copy, who, why in (("by the same supervisor in the same words", s2, SUP, "Cheaper to repair"),
                             ("in other words", s2, SUP, "A scratch"),
                             ("by somebody else, from a copy with no suggestion yet", DRAFT, SUP2, "Cheaper to repair"),
                             ("in other words, from a copy with no suggestion yet", DRAFT, SUP, "A scratch")):
    d = dict(copy, notClaimSuggest={"why": why})
    check("a new suggestion after the clearing is accepted: %s" % name, gc(d, s2, False, who, LATER) is None
          and d["notClaimSuggest"] == {"why": why, "by": who["id"], "at": LATER}
          and d["suggestLog"] == s2["suggestLog"] + [{"what": "suggest", "why": why, "by": who["id"], "at": LATER}])
d = dict(m2, closed=dict(MARK))
check("the owner marks a reopened claim again, in the same words", gc(d, m2, False, OWNER, LATER) is None
      and d["closed"] == dict(MARK, by="u-own", at=LATER) and len(d["closeLog"]) == 3)
check("...a supervisor marking it is still refused", gc(dict(m2, closed=dict(MARK)), m2, False, SUP, LATER) == OWNER_MARKS)
check("...and reopening it, from a copy that has the mark, too", gc(dict(m3, closed=None), m3, False, SUP, LATER) == OWNER_REOPENS)
d = dict(DRAFT, notClaimSuggest=None)
check("a suggestion withdrawn before its first copy came back is withdrawn", gc(d, s1, False, SUP, LATER) is None
      and d["notClaimSuggest"] is None and [e["what"] for e in d["suggestLog"]] == ["suggest", "clear"])
d = dict(s1, closed="x")
check("a close that is no close is refused, however old the copy", gc(d, m2, False, OWNER, LATER) == "closed: this is not a step")

d = {"closeLog": [{"what": "close", "how": "settled", "by": "u-someone", "at": 1}]}
check("a forged closeLog with no close is replaced by the stored one",
      gc(d, closed, True) is None and d.get("closeLog") == closed["closeLog"])
d = {"closeLog": [{"what": "close", "how": "settled", "by": "u-someone", "at": 1}]}
check("a forged closeLog on a claim with none is removed", gc(d, TOLD, True) is None and "closeLog" not in d)

# ------------------------------------------------------------------ 6. the paper's photo
print("\n6. A bus's Insurance paper: a picture, never a PDF")


def paper(photo, type_="Insurance", number="AB12/34"):
    return {"type": type_, "number": number, "expiry": "2027-03-31", "photo": photo}


check("an Insurance paper's photo newly .../<32hex>.pdf -> %r" % PAPER_PDF,
      R.paper_pdf_problem([paper(PDF_URL)], [paper(None)]) == PAPER_PDF)
check("a new Insurance paper with a PDF photo is refused the same way",
      R.paper_pdf_problem([paper(PDF_URL)], []) == PAPER_PDF)
check("the type is case-blind ('insurance ')",
      R.paper_pdf_problem([paper(PDF_URL, type_="insurance ")], None) == PAPER_PDF)
check("a data:application/pdf photo is refused",
      R.paper_pdf_problem([paper("data:application/pdf;base64,JVBERi0xLjQK")], [paper(None)]) == PAPER_PDF)
check("the same PDF on a Fitness paper is accepted",
      R.paper_pdf_problem([paper(PDF_URL, type_="Fitness")], [paper(None, type_="Fitness")]) is None)
check("an unchanged stored PDF photo is not refused",
      R.paper_pdf_problem([paper(PDF_URL)], [paper(PDF_URL)]) is None)
check("a .jpg photo is accepted",
      R.paper_pdf_problem([paper("https://files.example/" + HEX + ".jpg")], [paper(None)]) is None)
check("no docs at all is no problem", R.paper_pdf_problem(None, None) is None)

# ------------------------------------------------------------------ 7. the policy of a change the bus was refused
print("\n7. The office corrects or renews a policy, and somebody has moved the same paper meanwhile")
# local midnight in India, as the app writes a paper's day: 18:30 the evening before in UTC
IST_DAY = lambda day: claim_mail.day_ms(day) - 5.5 * 3600000


def has(*papers):
    return {"id": "B1", "docs": [{"type": t, "number": n, "expiry": e, **({"removedAt": 1} if off else {})}
                                 for t, n, e, off in [(p + (False,))[:4] if len(p) < 4 else p for p in papers]]}


A, B, C = "2027-03-31", "2027-04-02", "2027-04-01"           # the day it had, the one the office typed, somebody else's
fixes, renews = policy(expiry=B, correctedFrom="po-B1-" + A), policy(expiry=B, renews="po-B1-" + A)
moved = has(("Insurance", "AB12/34", IST_DAY(C)))
check("corrected to another day meanwhile: left behind", R.left_behind(fixes, moved) is True)
check("renewed under the same number meanwhile: left behind", R.left_behind(renews, moved) is True)
check("a day kept as text is the same day", R.left_behind(fixes, has(("Insurance", "ab 12/34", C))) is True
      and R.left_behind(fixes, has(("Insurance", "ab 12/34", B))) is False)
check("the bus has taken the change: the policy goes with it", R.left_behind(fixes, has(("Insurance", "AB12/34", IST_DAY(B)))) is False
      and R.left_behind(renews, has(("Insurance", "AB12/34", IST_DAY(B)))) is False)
check("the bus has not come yet: nothing is known", R.left_behind(fixes, has(("Insurance", "AB12/34", IST_DAY(A)))) is False
      and R.left_behind(renews, has(("Insurance", "AB12/34", IST_DAY(A)))) is False)
check("a paper that is marked removed is no paper", R.left_behind(fixes, has(("Insurance", "AB12/34", IST_DAY(B), True),
                                                                             ("Insurance", "AB12/34", IST_DAY(C)))) is True)
other = dict(fixes, number="NEW/1")
check("its number corrected too, and the paper it was has moved: left behind", R.left_behind(other, moved) is True)
check("...has not moved, or has the new number by now: not",
      R.left_behind(other, has(("Insurance", "AB12/34", IST_DAY(A)))) is False
      and R.left_behind(other, has(("Insurance", "AB12/34", IST_DAY(A), True), ("Insurance", "NEW/1", IST_DAY(B)))) is False)
check("a renewal under a number of its own is a paper more", R.left_behind(dict(renews, number="NEW/1"), moved) is False)
check("another paper of the bus says nothing of the insurance",
      R.left_behind(fixes, has(("Fitness", "AB12/34", IST_DAY(C)), ("Insurance", "AB12/34", IST_DAY(B)))) is False)
check("a policy typed in for the first time comes from nowhere", R.left_behind(policy(expiry=B), moved) is False)
check("nor does a mark, nor one whose bus is not there, nor one that names another bus's policy",
      not R.left_behind(mark("off", correctedFrom="po-B1-" + A), moved) and not R.left_behind(fixes, None)
      and not R.left_behind(fixes, {"_deleted": True}) and not R.left_behind(dict(fixes, correctedFrom="po-B2-" + A), moved))

print("\nRESULT: " + ("ALL PASS" if not fails else "%d FAILED -> %s" % (len(fails), fails)))
sys.exit(1 if fails else 0)
