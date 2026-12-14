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
    only owner and supervisor receive.
  * A follow-up, once written, is never changed or deleted.

Every check below was broken on purpose and seen to go red (the mutations are
listed in the build report).

    python3 test_insurance_rules.py
"""
import ast
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import insurance_rules as R  # noqa: E402

fails = []
OWNER = {"id": "u-own", "role": "owner"}
SUP = {"id": "u-sup", "role": "supervisor"}
NOW = 1_800_000_000_000
LATER = NOW + 60_000
HEX = "0123456789abcdef0123456789abcdef"
PDF_URL = "https://files.example/" + HEX + ".pdf"

BAD_ID = "a policy record must be po-<bus>-<expiry>, off-<bus> or hand-<bus>"
BAD_PDF = "a policy holds at most one PDF, and only as this server's upload"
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
check("CLAIM_REPLAY_EXTRA", R.CLAIM_REPLAY_EXTRA == ("closeLog",))
check("OFF_REASONS", R.OFF_REASONS == ("sold", "scrapped", "duplicate", "notours", "other"))
check("COVERS", R.COVERS == ("comp", "tp"))
check("RUPEES_MAX", R.RUPEES_MAX == 100_000_000)

# The module is imported by sync_server at start-up, so it must not import sync_server back, and it carries no
# dependency the server does not already have: the standard library and claim_mail (for norm_policy), nothing else.
with open(os.path.join(HERE, "insurance_rules.py"), encoding="utf-8") as f:
    tree = ast.parse(f.read())
imported = set()
for node in ast.walk(tree):
    if isinstance(node, ast.Import):
        imported |= {a.name.split(".")[0] for a in node.names}
    elif isinstance(node, ast.ImportFrom):
        imported.add((node.module or "").split(".")[0])
foreign = sorted(m for m in imported if m not in sys.stdlib_module_names and m != "claim_mail")
check("imports only the standard library and claim_mail (got %s)" % foreign, not foreign)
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
policy_refused("a picture in pdf", policy(pdf=["https://x/a.jpg"]), BAD_PDF)
policy_refused("a PDF not named as this server names an upload", policy(pdf=["https://x/policy.pdf"]), BAD_PDF)
policy_refused("pdf as a bare string, not a list of one", policy(pdf=PDF_URL), BAD_PDF)
check("one upload PDF is accepted", gp(policy(pdf=[PDF_URL])) is None)
policy_refused("renews that is not a po- id", policy(renews="B1-2026-03-31"), BAD_ID)
check("renews a po- id is accepted", gp(policy(renews="po-B1-2026-03-31")) is None)

tomb = {"id": "po-B1-2027-03-31", "kind": "policy", "busId": "B1", "_deleted": True}
policy_refused("a delete without correctedTo", dict(tomb), NOT_DELETED)
policy_refused("a delete whose correctedTo is another bus", dict(tomb, correctedTo="po-B2-2027-04-30"), NOT_DELETED)
policy_refused("a delete whose correctedTo is itself", dict(tomb, correctedTo="po-B1-2027-03-31"), NOT_DELETED)
check("a delete corrected to another term of the same bus is accepted",
      gp(dict(tomb, correctedTo="po-B1-2027-04-30")) is None)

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
check("a not-claimed claim reopened is accepted", gc(d, notclaimed, False, SUP, LATER) is None
      and [e.get("what") for e in d.get("closeLog")] == ["close", "reopen"])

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

print("\nRESULT: " + ("ALL PASS" if not fails else "%d FAILED -> %s" % (len(fails), fails)))
sys.exit(1 if fails else 0)
