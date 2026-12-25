#!/usr/bin/env python3
"""The insurance tracker's read boundary and its server wiring.

insurance-tracker-contract.md §3 (who receives `policies` and `claimnotes`), as
insurance-tracker-owner-answers.md §2, §3 and §6 amend it,
§2.1 (`not_claimed` on the two claim routes), §5.2 (a correction's two records)
and §6 (the rules, wired through push). The rules themselves are
test_insurance_rules.py's; this file holds the parts that need the server:

  * `policies` reaches the owner, the supervisor and the office, `claimnotes`
    the first two, and /pull's SQL skips each for everybody else rather than
    reading and redacting it. A policy carries a premium and the policy PDF's
    link; a follow-up carries what an insurer said about money.
  * The bus's Insurance paper still reaches every login with its number and its
    expiry, which is what a driver shows at a police check; its photo reaches
    only those who keep the policies.
  * The sets cannot drift quietly: a widened read or write set refuses the
    import and turns /health's permsOk false.
  * Every new rule is reached through push(), not only callable.
  * The office's save reaches the bus's Insurance paper and the insurer link, and
    nothing else of either record: not a registration, not an insurer's address.
  * An old copy undoes nothing: not a newer paper or link by the office's save, not
    a cleared suggestion or a reopened claim by somebody's other edit of the claim.

Every check below was broken on purpose and seen to go red (the mutations are
in the build report).

    /usr/bin/python3 test_insurance_roles.py
"""
import contextlib
import io
import json
import os
import subprocess
import sys
import tempfile

os.environ["DB_PATH"] = tempfile.mktemp(suffix=".db")
os.environ.pop("ENABLE_DEMO_SEED", None)
for k in ("DATABASE_URL", "TURSO_URL", "TURSO_DATABASE_URL"):
    os.environ.pop(k, None)
# Mail not set up, so a claim send that gets past the not-claimed check stops at
# mail_not_set and never reaches for a mail server.
for k in ("SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_PASS", "CLAIM_MAIL_FROM", "CLAIM_MAIL_CC",
          "CLAIM_MAIL_MAX_MB"):
    os.environ.pop(k, None)
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import sync_server as S  # noqa: E402
import v2_perms as P  # noqa: E402
import insurance_rules as IR  # noqa: E402

fails = []
OWNER = {"id": "u-own", "role": "owner"}
SUP = {"id": "u-sup", "role": "supervisor"}
SUP_ME = {"id": "u-sup", "role": "supervisor", "name": "Supervisor One"}
MANAGERS = [OWNER, SUP]
OFFICE = {"id": "u-office", "role": "office"}
INSURERS = [OWNER, SUP, OFFICE]
OTHERS = ["crewmanager", "store", "mechanic", "driver", "conductor"]      # they keep no policies
LOG = io.StringIO()


def check(name, cond):
    print(("  ok  " if cond else " FAIL ") + name)
    if not cond:
        fails.append(name)


_clock = {"t": S.now_ms()}


def push(actor, records):
    """One push of [(store, id, data), ...], each a little later than the last, as a device's outbox sends them."""
    out = []
    c = S.db()
    _clock["t"] = max(_clock["t"], c.execute("SELECT COALESCE(MAX(updatedAt),0) FROM records").fetchone()[0])
    c.close()
    for store, rid, data in records:
        # Never behind what is stored, whose stamp the server may have moved on, or the push would lose as stale.
        _clock["t"] = max(_clock["t"] + 1, S.now_ms())
        out.append({"store": store, "id": rid, "updatedAt": _clock["t"], "data": dict(data)})
    with contextlib.redirect_stdout(LOG):
        return S.push(out, actor)


def push1(actor, store, rid, data):
    return push(actor, [(store, rid, data)])


def reasons(r):
    return [x.get("reason", "") for x in r.get("refused") or []]


def stored(store, rid):
    c = S.db()
    row = c.execute("SELECT data, rev FROM records WHERE store=? AND id=?", (store, rid)).fetchone()
    c.close()
    return (json.loads(row[0]), row[1]) if row else (None, None)


def server_write(store, rid, data):
    """A record put straight into the table, as claimSend writes a sent claim: no push, no guard."""
    with S._lock:
        c = S.db()
        rev = c.execute("SELECT COALESCE(MAX(rev),0) FROM records").fetchone()[0]
        S._upsert_record(c, store, rid, dict(data, id=rid), S.now_ms(), rev)
        c.commit()
        c.close()


def drain(actor, only=None):
    seen, since = {}, 0
    for _ in range(50):
        got = S.pull(since, actor=actor, only=only)
        for r in got["records"]:
            seen[(r["store"], r["id"])] = r["data"]
        if not got["more"]:
            break
        since = got["maxRev"]
    return seen


def raises(fn):
    try:
        fn()
    except RuntimeError:
        return True
    return False


# A 32-hex upload name, as /upload mints them. Nothing here is a real policy, person or phone.
HEX = "0123456789abcdef0123456789abcdef"
PAPER = {"type": "Insurance", "number": "TEST/POL/1", "expiry": "2027-03-31",
         "photo": "https://example.invalid/uploads/%s.jpg" % HEX}
BUS = {"regNo": "XX00TS0001", "docs": [dict(PAPER)]}


print("1. Policies: owner, supervisor, office. Follow-ups: owner, supervisor. The query skips them for everybody else")
server_write("buses", "bus-1", BUS)
server_write("policies", "po-bus-1-2027-03-31",
             {"kind": "policy", "busId": "bus-1", "number": "TEST/POL/1", "numberKey": "TEST/POL/1",
              "expiry": "2027-03-31", "premium": 41000, "pdf": ["https://example.invalid/uploads/%s.pdf" % HEX],
              "enteredBy": "u-own", "enteredAt": 1})
server_write("policies", "off-bus-1", {"kind": "off", "busId": "bus-1", "on": True, "reason": "sold",
                                       "by": "u-own", "at": 1})
server_write("claimnotes", "cn-seed0001", {"claimId": "cl-inc-0", "incidentId": "inc-0",
                                           "text": "Surveyor says the estimate is too high", "by": "u-sup", "at": 1})
SEEDED = {("policies", "po-bus-1-2027-03-31"), ("policies", "off-bus-1"), ("claimnotes", "cn-seed0001")}
for role in OTHERS:
    a = {"id": "u-" + role, "role": role}
    check("%-11s may not write policies or claimnotes" % role,
          not S.may_write(role, "policies") and not S.may_write(role, "claimnotes"))
    never = S._never_for(a)
    check("  %-9s /pull's SQL skips both stores" % role, "policies" in never and "claimnotes" in never)
    got = drain(a)
    leaked = sorted(k for k in got if k[0] in ("policies", "claimnotes"))
    check("  %-9s a full drain receives no record of either%s" % (role, " -> " + str(leaked) if leaked else ""),
          not leaked)
    page = S.pull(0, actor=a, only=["policies", "claimnotes"])
    check("  %-9s ...and asking for them by name gets nothing" % role, page["records"] == [])
    for st, rid in sorted(SEEDED):
        rec = {"store": st, "id": rid, "rev": 1, "updatedAt": 1, "data": stored(st, rid)[0]}
        if S.redact_for(dict(a, crewId="c", busId="bus-1"), rec) is not None:
            check("  %-9s redact_for withholds %s/%s" % (role, st, rid), False)
for a in INSURERS:
    want = SEEDED if a in MANAGERS else {k for k in SEEDED if k[0] == "policies"}
    got = drain(a)
    check("%-11s receives %s" % (a["role"], "the policy, the mark and the note" if a in MANAGERS
                                 else "the policy and the mark, not the note"),
          {k for k in got if k[0] in ("policies", "claimnotes")} == want)
    check("  %-9s ...whole: the PDF link and the premium included" % a["role"],
          got.get(("policies", "po-bus-1-2027-03-31"), {}).get("premium") == 41000
          and got.get(("policies", "po-bus-1-2027-03-31"), {}).get("pdf"))
    page = S.pull(0, actor=a, only=["policies", "claimnotes"])
    check("  %-9s ...and by name" % a["role"], {(r["store"], r["id"]) for r in page["records"]} == want)
check("the office may not write a claim's follow-ups", not S.may_write("office", "claimnotes")
      and "claimnotes" in S._never_for(OFFICE))

print("\n2. The policy's document: the Insurance paper's photo, for those who keep the policies and nobody else")
BARE = {k: v for k, v in PAPER.items() if k != "photo"}
OLD_ONE = dict(PAPER, type=" insurance", number="TEST/POL/0", removedAt=5, removedBy="u-own")
PUC = {"type": "PUC", "number": "P-1", "expiry": "2027-01-01", "photo": "https://example.invalid/uploads/puc.jpg"}
DOCS = [dict(PAPER), OLD_ONE, PUC]
server_write("buses", "bus-p", {"regNo": "XX00TS0009", "crewPhone": "test", "docs": DOCS})
for role in OTHERS:
    a = {"id": "u-" + role, "role": role}
    for how, only in (("a full drain", None), ("asking by name", ["buses"])):
        bus = drain(a, only).get(("buses", "bus-p")) or {}
        docs = bus.get("docs") or []
        check("a %-11s %s: the number and the expiry, no photo" % (role, how), docs[:1] == [BARE])
        check("  ...nor on a removed one, however its type is typed", len(docs) == 3 and "photo" not in docs[1]
              and docs[1].get("number") == "TEST/POL/0")
        check("  ...another paper keeps its photo", docs[2:] == [PUC])
        check("  ...and the copy is marked partial, so a device never sends it back", bus.get("_redacted") is True)
for a in INSURERS:
    for only in (None, ["buses"]):
        bus = drain(a, only).get(("buses", "bus-p")) or {}
        check("a %-11s receives every paper whole" % a["role"], bus.get("docs") == DOCS)
check("a bus whose Insurance paper holds no photo is not marked partial for it",
      S.redact_for({"id": "c", "role": "crewmanager"}, {"store": "buses", "id": "b", "rev": 1, "updatedAt": 1,
                                                        "data": {"id": "b", "docs": [BARE, PUC]}})["data"]
      == {"id": "b", "docs": [BARE, PUC]})
check("the stored bus still has the photo", stored("buses", "bus-p")[0]["docs"] == DOCS)
# The other half: a copy without the photo is never written back over the stored one, because nobody who is sent one
# may write a bus.
check("every login that may write a bus keeps the policies", {r for r in P.ALL_ROLES if S.may_write(r, "buses")}
      <= set(P.INSURANCE_ROLES))
for role in OTHERS:
    r = push1({"id": "u-" + role, "role": role}, "buses", "bus-p", {"regNo": "XX00TS0009", "docs": [BARE]})
    check("a %s's push of a bus is refused by role" % role, reasons(r) == ["role may not write this store"])
    r = push1({"id": "u-" + role, "role": role}, "meta", "garage", {"key": "garage", "policyInsurer": {"X": "i1"}})
    check("  ...and of the garage row", reasons(r) == ["role may not write this store"])

print("\n3. One set, named once")
check("read_roles(policies) is exactly owner, supervisor and office",
      P.read_roles("policies") == {"owner", "supervisor", "office"})
check("...and is INSURANCE_ROLES", P.read_roles("policies") == P.INSURANCE_ROLES)
check("STORE_READ_ROLES[policies] is INSURANCE_ROLES", P.STORE_READ_ROLES["policies"] == P.INSURANCE_ROLES)
check("may_insure: owner, supervisor and office, nobody else",
      {r for r in P.ALL_ROLES if P.may_insure(r)} == {"owner", "supervisor", "office"})
check("may_mark_not_claimed: the owner, nobody else", {r for r in P.ALL_ROLES if P.may_mark_not_claimed(r)} == {"owner"})
check("may_suggest_not_claim: owner and supervisor",
      {r for r in P.ALL_ROLES if P.may_suggest_not_claim(r)} == {"owner", "supervisor"})
check("the policy writers are the readers", set(S.WRITE_ROLES["policies"]) == set(P.INSURANCE_ROLES))
check("read_roles(claimnotes) is the claim drafters", P.read_roles("claimnotes") == set(P.CLAIM_DRAFTERS))
check("a follow-up's writers are the claim's writers, one set object",
      S.WRITE_ROLES["claimnotes"] is S.WRITE_ROLES["claims"])
for table in ("V1_COMPAT_READ", "OWN_ROWS_ONLY", "OWN_ROWS_MEMBER", "FIELD_REDACT"):
    check("policies is in no %s row" % table, "policies" not in getattr(P, table))
check("/health's permsOk holds", S.perms_ok())
# The read-scope digest moves for the three roles that gained the stores and for nobody else, so roughly a hundred
# devices do not rewind their cursors after the deploy (contract §3).
_now_dig = {r: P.read_scope_digest(r) for r in P.ALL_ROLES}
_saved = {k: P.STORE_READ_ROLES.pop(k) for k in ("policies", "claimnotes")}
try:
    _was_dig = {r: P.read_scope_digest(r) for r in P.ALL_ROLES}
finally:
    P.STORE_READ_ROLES.update(_saved)
check("the read-scope digest moves for owner, supervisor and office",
      all(_now_dig[r] != _was_dig[r] for r in ("owner", "supervisor", "office")))
check("...and for none of the five others", all(_now_dig[r] == _was_dig[r] for r in OTHERS))

print("\n4. Drift is loud")
_w = S.WRITE_ROLES["policies"]
S.WRITE_ROLES["policies"] = set(_w) - {"office"}
try:
    check("the office no policy writer: assert_insurance_roles raises", raises(lambda: P.assert_insurance_roles(S.WRITE_ROLES)))
    check("...and /health's permsOk is false", S.perms_ok() is False)
finally:
    S.WRITE_ROLES["policies"] = _w
_w = S.WRITE_ROLES["buses"]
S.WRITE_ROLES["buses"] = set(_w) | {"store"}
try:
    check("a bus writer who is not sent the policy photo: assert_insurance_roles raises",
          raises(lambda: P.assert_insurance_roles(S.WRITE_ROLES)))
    check("...and permsOk is false", S.perms_ok() is False)
finally:
    S.WRITE_ROLES["buses"] = _w
for label, table, value in (("a driver reader in STORE_READ_ROLES", "STORE_READ_ROLES", P.ALL_ROLES),
                            ("an office v1-compat row", "V1_COMPAT_READ", frozenset({"office"})),
                            ("a FIELD_REDACT row", "FIELD_REDACT", ("premium",))):
    t = getattr(P, table)
    had, was = "policies" in t, t.get("policies")
    t["policies"] = value
    try:
        check("%s for policies: assert_insurance_roles raises" % label,
              raises(lambda: P.assert_insurance_roles(S.WRITE_ROLES)))
        check("...and permsOk is false", S.perms_ok() is False)
    finally:
        if had:
            t["policies"] = was
        else:
            t.pop("policies", None)
_p = P.INSURANCE_PART_WRITERS
for label, value in (("nobody", ()), ("the crew manager too", ("office", "crewmanager")),
                     ("a supervisor, who may write the whole record", ("office", "supervisor"))):
    P.INSURANCE_PART_WRITERS = frozenset(value)
    try:
        check("part-writers %s: assert_insurance_roles raises" % label,
              raises(lambda: P.assert_insurance_roles(S.WRITE_ROLES)))
        check("...and permsOk is false", S.perms_ok() is False)
    finally:
        P.INSURANCE_PART_WRITERS = _p
for st in ("buses", "meta"):
    _w = S.WRITE_ROLES[st]
    S.WRITE_ROLES[st] = set(_w) | {"office"}
    try:
        check("the office given all of %s: assert_insurance_roles raises" % st,
              raises(lambda: P.assert_insurance_roles(S.WRITE_ROLES)))
    finally:
        S.WRITE_ROLES[st] = _w
_m = P.NOT_CLAIM_MARKERS
P.NOT_CLAIM_MARKERS = frozenset({"owner", "office"})
try:
    check("a not-claimed marker who does not draft claims: assert_claim_roles raises",
          raises(lambda: P.assert_claim_roles(S.WRITE_ROLES)))
finally:
    P.NOT_CLAIM_MARKERS = _m
_r = P.STORE_READ_ROLES["claimnotes"]
P.STORE_READ_ROLES["claimnotes"] = P.REVIEWERS
try:
    check("claimnotes read by the reviewers: assert_claim_roles raises",
          raises(lambda: P.assert_claim_roles(S.WRITE_ROLES)))
    check("...and permsOk is false", S.perms_ok() is False)
finally:
    P.STORE_READ_ROLES["claimnotes"] = _r
_w = S.WRITE_ROLES["claimnotes"]
S.WRITE_ROLES["claimnotes"] = {"owner"}
try:
    check("claimnotes written by fewer than the claim: assert_claim_roles raises",
          raises(lambda: P.assert_claim_roles(S.WRITE_ROLES)))
finally:
    S.WRITE_ROLES["claimnotes"] = _w
check("restored, permsOk holds again", S.perms_ok())


def _import_with(widen):
    env = dict(os.environ, DB_PATH=tempfile.mktemp(suffix=".db"), PYTHONUTF8="1")
    code = ("import sys; sys.path.insert(0, %r); import v2_perms as P; %s; import sync_server" % (HERE, widen))
    return subprocess.run([sys.executable, "-c", code], env=env, capture_output=True, text=True, timeout=120)


_bad = _import_with("P.STORE_READ_ROLES['policies'] = P.ALL_ROLES")
check("the server refuses to start with policies read by every role",
      _bad.returncode != 0 and "RuntimeError" in _bad.stderr and "policies" in _bad.stderr)
_good = _import_with("pass")
check("...and starts with the table as it is (so the refusal above is that, and nothing else)",
      _good.returncode == 0)

print("\n5. Wired through push()")
POL = {"kind": "policy", "busId": "bus-2", "number": " ts 12 / 34 ", "expiry": "2027-06-30", "start": "2026-07-01",
       "premium": 39000, "idv": 2500000, "cover": "comp", "how": "walk",
       "pdf": ["https://example.invalid/uploads/%s.pdf" % HEX]}
r = push1(OWNER, "policies", "po-bus-2-2027-06-30", dict(POL, enteredBy="u-someone", enteredAt=5, changedBy="u-x"))
got = stored("policies", "po-bus-2-2027-06-30")[0] or {}
check("an owner's policy lands", r["applied"] == 1 and not r["refused"])
check("...with enteredBy from the token, not the forged one", got.get("enteredBy") == "u-own")
check("...enteredAt from the server's clock", isinstance(got.get("enteredAt"), int) and got["enteredAt"] > 5)
check("...no changedBy on a first write, forged or not", "changedBy" not in got)
check("...and numberKey written by the server", got.get("numberKey") == "TS12/34")
# The PDF is a joined field on the device (v2/sync.js JOINED), so a push can arrive without it.
r = push1(SUP, "policies", "po-bus-2-2027-06-30", {k: v for k, v in POL.items() if k != "pdf"})
got2 = stored("policies", "po-bus-2-2027-06-30")[0] or {}
check("a later write that leaves the PDF out keeps it (policies merges)", r["applied"] == 1
      and got2.get("pdf") == POL["pdf"])
check("...and enteredBy is carried, not moved", got2.get("enteredBy") == "u-own")
r = push1(OWNER, "policies", "po-bus-2-2027-06-31", dict(POL, expiry="2027-06-31"))
check("a policy whose expiry is not a real day is refused, by the rule's own words",
      reasons(r) == ["a policy must have the date it runs out, as YYYY-MM-DD"])
for role in ("driver", "office", "crewmanager"):
    if role != "office":
        r = push1({"id": "u-" + role, "role": role}, "policies", "off-bus-2", {"kind": "off", "busId": "bus-2", "on": False})
        check("a %s's push to policies is refused by role" % role, reasons(r) == ["role may not write this store"])
    r = push1({"id": "u-" + role, "role": role}, "claimnotes", "cn-x" + role, {"text": "x"})
    check("  ...and to claimnotes" , reasons(r) == ["role may not write this store"])
check("nothing a refused login pushed was stored", stored("policies", "off-bus-2")[0] is None)
r = push1(OFFICE, "policies", "po-bus-o-2027-06-30", dict(POL, busId="bus-o", enteredBy="u-own"))
check("the office's policy lands, entered by the office", r["applied"] == 1 and not r["refused"]
      and (stored("policies", "po-bus-o-2027-06-30")[0] or {}).get("enteredBy") == "u-office")

server_write("buses", "bus-2", {"regNo": "XX00TS0002", "docs": [dict(PAPER)]})
_pdf_url = "https://example.invalid/uploads/%s.pdf" % HEX
r = push1(OWNER, "buses", "bus-2", {"regNo": "XX00TS0002", "docs": [dict(PAPER, photo=_pdf_url)]})
check("a bus write putting a PDF on the Insurance paper's photo is refused",
      reasons(r) == ["a paper's photo is a picture; a PDF goes on the policy"])
check("...and the paper keeps its picture", (stored("buses", "bus-2")[0]["docs"][0]).get("photo") == PAPER["photo"])
r = push1(OWNER, "buses", "bus-2", {"regNo": "XX00TS0002",
                                    "docs": [dict(PAPER, photo="https://example.invalid/uploads/%s.png" % HEX)]})
check("a new picture on it lands", r["applied"] == 1 and not r["refused"])

# A told claim to write follow-ups on.
INC = {"type": "accident", "busId": "bus-1", "driverId": "d1", "note": "Test accident", "at": S.now_ms() - 7200000}
push1(SUP, "incidents", "inc-1", dict(INC))
r = push1(SUP, "claims", "cl-inc-1", {"incidentId": "inc-1", "toldOtherWayAt": S.now_ms() - 60000, "toldHow": "phone"})
check("(a claim told by phone, to write follow-ups on)", r["applied"] == 1)
NOTE = {"claimId": "cl-inc-1", "incidentId": "inc-1", "text": "Surveyor visited; estimate to follow",
        "lookAgain": "2026-12-20", "by": "u-forged", "at": 7}
r1 = push1(SUP, "claimnotes", "cn-dev0001", NOTE)
n1, rev1 = stored("claimnotes", "cn-dev0001")
check("a follow-up lands, by the token and at the server's clock",
      r1["applied"] == 1 and n1 and n1.get("by") == "u-sup" and n1.get("at", 0) > 7)
r2 = push1(SUP, "claimnotes", "cn-dev0001", NOTE)
n2, rev2 = stored("claimnotes", "cn-dev0001")
check("the same follow-up pushed again, byte for byte, is applied", r2["applied"] == 1 and not r2["refused"])
check("...and stored once: not rewritten, not restamped", n2 == n1 and rev2 == rev1)
r3 = push1(SUP, "claimnotes", "cn-dev0001", dict(NOTE, text="Changed my mind"))
check("a changed second push is refused", reasons(r3) == ["a follow-up cannot be changed once written"])
check("...and the note is as first written", stored("claimnotes", "cn-dev0001")[0] == n1)
r = push1(SUP, "claimnotes", "cn-dev0002", dict(NOTE, claimId="cl-inc-404", incidentId="inc-404"))
check("a follow-up on a claim the server does not hold is refused",
      reasons(r) == ["a follow-up goes on a claim the insurer has been told about"])

print("\n5b. A correction's two records, in either order (contract §5.2)")
# A correction that moves the expiry writes the new term and a tombstone of the old one. The device sends the new one
# first; but each record is judged on its own, and if the tombstone landed first the new record would find nothing
# live to take its enteredBy from and would name the corrector as the person who entered the policy.
for order in ("new record first", "tombstone first"):
    bus = "bus-c1" if order == "new record first" else "bus-c2"
    old_id, new_id = "po-%s-2027-01-31" % bus, "po-%s-2027-02-28" % bus
    push1(OWNER, "policies", old_id, {"kind": "policy", "busId": bus, "number": "TEST/C/1", "expiry": "2027-01-31"})
    first = stored("policies", old_id)[0]
    new = (("policies", new_id, {"kind": "policy", "busId": bus, "number": "TEST/C/1", "expiry": "2027-02-28",
                                 "correctedFrom": old_id, "how": "correct"}))
    tomb = (("policies", old_id, {"kind": "policy", "busId": bus, "_deleted": True, "correctedTo": new_id}))
    r = push(SUP, [new, tomb] if order == "new record first" else [tomb, new])
    got = stored("policies", new_id)[0] or {}
    check("%s: both land" % order, r["applied"] == 2 and not r["refused"])
    check("  ...the new term keeps who entered the policy, and when",
          got.get("enteredBy") == "u-own" and got.get("enteredAt") == first.get("enteredAt"))
    check("  ...and names the corrector as the change", got.get("changedBy") == "u-sup" and got.get("changedAt"))
    check("  ...and the old term is a tombstone", (stored("policies", old_id)[0] or {}).get("_deleted") is True)
# A tombstone's stamps are the server's too: one carrying a forged enteredBy for a term the server never held cannot
# lend that name to the record that names it.
r = push(SUP, [("policies", "po-bus-c3-2027-01-31", {"kind": "policy", "busId": "bus-c3", "_deleted": True,
                                                     "correctedTo": "po-bus-c3-2027-02-28",
                                                     "enteredBy": "u-forged", "enteredAt": 1}),
               ("policies", "po-bus-c3-2027-02-28", {"kind": "policy", "busId": "bus-c3", "number": "TEST/C/3",
                                                     "expiry": "2027-02-28", "correctedFrom": "po-bus-c3-2027-01-31"})])
check("a forged enteredBy on a tombstone is not kept",
      "enteredBy" not in (stored("policies", "po-bus-c3-2027-01-31")[0] or {}))
check("...and is not lent to the new record", (stored("policies", "po-bus-c3-2027-02-28")[0] or {}).get("enteredBy")
      == "u-sup")
r = push1(SUP, "policies", "po-bus-c1-2027-02-28", {"kind": "policy", "busId": "bus-c1", "_deleted": True})
check("a policy deleted without a correction is still refused",
      reasons(r) == ["a policy is history: it is not deleted, only corrected"])

print("\n5b2. A policy is not erased by a delete that names a term that is not there (v2 stage-5 review F2)")
# The reviewer's reproduction: {_deleted, correctedTo: <any well-formed po- id>} was accepted, and the stored row became
# a tombstone with its number, premium and PDF gone. Now the term named must exist, on the same bus, and be live: stored,
# or in the same push (a device may send the tombstone first). Broken on purpose by mutantsR1.py in
# .superpowers/sdd/insurance-tracker-next-ui: each check below goes red with the guard's `target` lines out.
def term(bus, expiry, **extra):
    return dict({"kind": "policy", "busId": bus, "number": "TEST/R/1", "expiry": expiry}, **extra)


GONE = "a policy is history: it is corrected to a term that is on this bus, not to one that is not"
for who in (OFFICE, OWNER):
    bus = "bus-f2-" + who["role"]
    old_id = "po-%s-2026-06-30" % bus
    push1(OWNER, "policies", old_id, term(bus, "2026-06-30", premium=42000, pdf=["https://files.example/%s.pdf" % HEX]))
    kept = stored("policies", old_id)[0]
    r = push1(who, "policies", old_id, {"kind": "policy", "busId": bus, "_deleted": True, "correctedTo": "po-%s-2099-01-01" % bus})
    check("%s: a delete corrected to a term that is not there is refused" % who["role"], reasons(r) == [GONE] and r["applied"] == 0)
    now = stored("policies", old_id)[0]
    check("  ...and the policy is as it was: number, premium, PDF, not deleted",
          now == kept and now.get("number") == "TEST/R/1" and now.get("premium") == 42000 and now.get("pdf") and not now.get("_deleted"))
    # The replacement stored first, the tombstone alone in its own push: accepted.
    new_id = "po-%s-2026-07-31" % bus
    push1(who, "policies", new_id, term(bus, "2026-07-31", correctedFrom=old_id, premium=42000))
    r = push1(who, "policies", old_id, {"kind": "policy", "busId": bus, "_deleted": True, "correctedTo": new_id})
    check("%s: a delete corrected to a stored term is accepted, and is the tombstone" % who["role"],
          r["applied"] == 1 and not r["refused"] and (stored("policies", old_id)[0] or {}).get("_deleted") is True)
    # In one push, the replacement behind its tombstone (a device may send either order).
    for order in ("replacement first", "tombstone first"):
        b2 = "bus-f2-%s-%s" % (who["role"], order.split()[0])
        o2, n2 = "po-%s-2026-06-30" % b2, "po-%s-2026-07-31" % b2
        push1(OWNER, "policies", o2, term(b2, "2026-06-30"))
        rep = ("policies", n2, term(b2, "2026-07-31", correctedFrom=o2))
        tb = ("policies", o2, {"kind": "policy", "busId": b2, "_deleted": True, "correctedTo": n2})
        r = push(who, [rep, tb] if order == "replacement first" else [tb, rep])
        check("%s, %s in one push: both land" % (who["role"], order), r["applied"] == 2 and not r["refused"]
              and (stored("policies", o2)[0] or {}).get("_deleted") is True and (stored("policies", n2)[0] or {}).get("number"))
# A replacement in the push that would itself be refused is not a replacement.
b3 = "bus-f2-bad"
o3 = "po-%s-2026-06-30" % b3
push1(OWNER, "policies", o3, term(b3, "2026-06-30"))
r = push(OFFICE, [("policies", "po-%s-2026-07-31" % b3, term(b3, "2026-07-31", number="")),
                  ("policies", o3, {"kind": "policy", "busId": b3, "_deleted": True, "correctedTo": "po-%s-2026-07-31" % b3})])
check("a replacement in the same push that is itself refused does not save the delete",
      sorted(reasons(r)) == sorted(["a policy must have its number", GONE]) and not (stored("policies", o3)[0] or {}).get("_deleted"))
# The replacement of another bus, in the same push, is not this bus's.
b4, b5 = "bus-f2-a", "bus-f2-b"
o4 = "po-%s-2026-06-30" % b4
push1(OWNER, "policies", o4, term(b4, "2026-06-30"))
r = push(OFFICE, [("policies", "po-%s-2026-07-31" % b5, term(b5, "2026-07-31")),
                  ("policies", o4, {"kind": "policy", "busId": b4, "_deleted": True, "correctedTo": "po-%s-2026-07-31" % b5})])
check("a term of another bus in the same push is not a replacement (refused by the same-bus rule, as before)",
      "a policy is history: it is not deleted, only corrected" in reasons(r) and not (stored("policies", o4)[0] or {}).get("_deleted"))

# A replacement that push() refuses BEFORE the guard cannot vouch for the delete (task R1 review). Each path is a push of
# [replacement, tombstone of the live term corrected to it], as the office and as the owner: nothing lands, the term stays.
DRIVER = {"id": "u-driver", "role": "driver"}
for who, how, want in (
        (OFFICE, "id mismatch", "record id does not match its data"),
        (OWNER, "id mismatch", "record id does not match its data"),
        (OFFICE, "redacted copy", "record is a redacted copy"),
        (OWNER, "redacted copy", "record is a redacted copy"),
        (DRIVER, "role gate", "role may not write this store")):
    b = "bus-f2-pre-%s-%s" % (who["role"], how.split()[0])
    o, n = "po-%s-2026-06-30" % b, "po-%s-2099-01-01" % b
    push1(OWNER, "policies", o, term(b, "2026-06-30", premium=42000))
    kept = stored("policies", o)[0]
    rep = term(b, "2099-01-01", correctedFrom=o)
    if how == "id mismatch":
        rep["id"] = "po-other"
    elif how == "redacted copy":
        rep["id"], rep["_redacted"] = n, True         # a device's copy carries its id; push checks the mark only then
    r = push(who, [("policies", n, rep), ("policies", o, {"kind": "policy", "busId": b, "_deleted": True, "correctedTo": n})])
    check("%s, %s: the replacement is refused and the delete is too, the term kept" % (who["role"], how),
          r["applied"] == 0 and want in reasons(r) and (who is DRIVER or GONE in reasons(r))
          and stored("policies", o)[0] == kept and stored("policies", n)[0] is None)

print("\n5c. A term corrected away and back again: A -> B -> A")
# The way back writes A's id again, over A's tombstone. A tombstone is the device's whole copy of the term plus
# `_deleted` and `correctedTo` (v2/db.js softDel), and the merge carried whatever the new body left out from it -- so
# the revived term came back saying it had been corrected to B, which is what marks a term as history.
SUP2 = {"id": "u-sup2", "role": "supervisor"}


for order in ("new record first", "tombstone first"):
    bus = "bus-r1" if order == "new record first" else "bus-r2"
    a, b = "po-%s-2027-01-31" % bus, "po-%s-2027-02-28" % bus
    push1(OWNER, "policies", a, term(bus, "2027-01-31", how="add"))
    first = stored("policies", a)[0]
    push(SUP, [("policies", b, term(bus, "2027-02-28", how="correct", correctedFrom=a)),
               ("policies", a, term(bus, "2027-01-31", how="add", _deleted=True, correctedTo=b))])
    back = ("policies", a, term(bus, "2027-01-31", how="correct", correctedFrom=b))
    tomb = ("policies", b, term(bus, "2027-02-28", how="correct", correctedFrom=a, _deleted=True, correctedTo=a))
    r = push(SUP2, [back, tomb] if order == "new record first" else [tomb, back])
    got = stored("policies", a)[0] or {}
    check("%s: the way back lands, and A is a live term again" % order,
          r["applied"] == 2 and not r["refused"] and not got.get("_deleted"))
    check("  ...without its tombstone's correctedTo", "correctedTo" not in got)
    check("  ...naming the term it replaces", got.get("correctedFrom") == b)
    check("  ...still entered by whoever entered it first",
          got.get("enteredBy") == "u-own" and got.get("enteredAt") == first.get("enteredAt"))
    check("  ...changed by the last corrector", got.get("changedBy") == "u-sup2")
    check("  ...and B is the tombstone now, pointing back at A", (stored("policies", b)[0] or {}).get("correctedTo") == a)
# The device may write the way back over its own copy of A's tombstone, and then the body brings correctedTo itself.
bus, a, b = "bus-r3", "po-bus-r3-2027-01-31", "po-bus-r3-2027-02-28"
push1(OWNER, "policies", a, term(bus, "2027-01-31"))
push(SUP, [("policies", b, term(bus, "2027-02-28", correctedFrom=a)),
           ("policies", a, term(bus, "2027-01-31", _deleted=True, correctedTo=b))])
r = push(SUP2, [("policies", a, term(bus, "2027-01-31", correctedFrom=b, correctedTo=b, _deleted=False)),
                ("policies", b, term(bus, "2027-02-28", _deleted=True, correctedTo=a))])
got = stored("policies", a)[0] or {}
check("a way back written over the device's own tombstone lands", r["applied"] == 2 and not r["refused"])
check("  ...and the correctedTo it brought is dropped", "correctedTo" not in got and not got.get("_deleted"))

print("\n5d. The office's save: the policy, the bus's Insurance paper and the insurer link, and nothing else")
OLD_INS = {"type": "insurance", "number": "", "expiry": 1700000000000}
FIT = {"type": "Fitness", "number": "F-1", "expiry": 1800000000000, "photo": "https://example.invalid/uploads/fit.jpg"}
BUS_O = {"regNo": "XX00TS0005", "crewPhone": "test", "odometer": 1000, "docs": [dict(OLD_INS), dict(FIT)]}
server_write("buses", "bus-5", BUS_O)
server_write("meta", "garage", {"key": "garage", "labourRate": 300, "latePenalty": 50, "dailyRevenue": 5000, "late": "09:30",
                                "insurers": [{"id": "i1", "name": "Test Insurer", "email": "claims@example.invalid"}],
                                "policyInsurer": {"OLD/1": "i1"}})


def content(rec):
    return {k: v for k, v in (rec or {}).items() if k not in S._META}


def papers(bid):
    return (stored("buses", bid)[0] or {}).get("docs") or []


NEW = {"type": "Insurance", "number": "TEST/OF/1", "expiry": 1830000000000}
before = content(stored("buses", "bus-5")[0])
copy = drain(OFFICE, ["buses"])[("buses", "bus-5")]
check("(the office's copy of the bus has fields missing, and is marked so)", copy.get("_redacted") is True and "crewPhone" not in copy)
body = dict(copy, docs=copy["docs"] + [dict(NEW, photo="")])
r = push1(OFFICE, "buses", "bus-5", body)
got, rev = stored("buses", "bus-5")
check("the office's renewal lands on the paper", r["applied"] == 1 and not r["refused"] and NEW in got["docs"])
check("...the papers there before are as they were", got["docs"][:2] == [OLD_INS, FIT])
check("...and so is the rest of the bus, the field it was not sent included",
      {k: v for k, v in content(got).items() if k != "docs"} == {k: v for k, v in before.items() if k != "docs"})
check("...written by the office, by the token", got.get("_by") == "u-office")
r = push1(OFFICE, "buses", "bus-5", body)
check("the same save again is applied and changes nothing", r["applied"] == 1 and stored("buses", "bus-5") == (got, rev))
check("the paper in force is the new one", S.claim_mail.paper_in_force(got)["number"] == "TEST/OF/1")

# From the copy the pull brings back after that save, as the device has it by then.
forged = dict(drain(OFFICE, ["buses"])[("buses", "bus-5")], regNo="FORGED", odometer=999999, company="FORGED", crewPhone="forged", photos=["x"], extra=1,
              _redacted=True, _createdBy="u-forged",
              docs=[dict(OLD_INS, photo="https://example.invalid/x.jpg"), dict(FIT, expiry=1, photo="forged"),
                    {"type": "PUC", "number": "forged", "expiry": 1}, dict(NEW, expiry=1840000000000, note="forged",
                                                                          photo="https://example.invalid/x.jpg")])
r = push1(OFFICE, "buses", "bus-5", forged)
got = stored("buses", "bus-5")[0]
check("an expiry moved in a body forged everywhere else: the expiry lands", r["applied"] == 1
      and got["docs"][2] == dict(NEW, expiry=1840000000000))
check("...no forged registration, odometer, phone, picture or new field",
      {k: v for k, v in content(got).items() if k != "docs"} == {k: v for k, v in before.items() if k != "docs"})
check("...no other paper changed or added, and no photo on the Insurance paper", got["docs"][:2] == [OLD_INS, FIT]
      and len(got["docs"]) == 3)
server_write("buses", "bus-6", {"regNo": "XX00TS0006", "docs": [dict(PAPER, expiry=1800000000000), dict(FIT)]})
r = push1(OFFICE, "buses", "bus-6", {"docs": [dict(PAPER, expiry=1830000000000, photo=_pdf_url)]})
check("a photo already on the paper stays, whatever the office sends, a PDF included",
      r["applied"] == 1 and papers("bus-6") == [dict(PAPER, expiry=1830000000000), FIT])

# A number corrected is the old paper marked removed and a new one, in one write (v2/screens/buses.js paperDocsSaved).
r = push1(OFFICE, "buses", "bus-6", {"docs": [dict(PAPER, expiry=1830000000000, ver=1, removedAt=5, removedBy="u-forged"),
                                              dict(FIT, removedAt=5, ver=1)]})
check("a removal on its own is not the office's: every paper stays", papers("bus-6") == [dict(PAPER, expiry=1830000000000), FIT])
FIX = {"type": "Insurance", "number": "TEST/OF/2", "expiry": 1830000000000}
fix = {"docs": [dict(PAPER, expiry=1830000000000, ver=1, removedAt=5, removedBy="u-forged"), FIX]}
r = push1(OFFICE, "buses", "bus-6", fix)
got, rev = stored("buses", "bus-6")
gone = next(d for d in got["docs"] if d["number"] == PAPER["number"])
check("a number corrected: the old paper removed, by the office and at the server's clock, the new one in force",
      r["applied"] == 1 and gone.get("removedBy") == "u-office" and gone.get("removedAt", 0) > 5 and gone.get("ver") == 1
      and S.claim_mail.paper_in_force(got) == FIX)
push1(OFFICE, "buses", "bus-6", fix)
check("...sent again, nothing moves", stored("buses", "bus-6") == (got, rev))
push1(OFFICE, "buses", "bus-6", {"docs": [dict(PAPER, expiry=1830000000000), FIX]})
check("...an older copy of the bus does not bring the removed paper back", papers("bus-6") == got["docs"])
push1(OFFICE, "buses", "bus-6", {"docs": [dict(PAPER, expiry=1850000000000, ver=2), FIX]})
back = S.claim_mail.paper_in_force(stored("buses", "bus-6")[0])
check("...a policy entered under its number again does", back.get("number") == PAPER["number"]
      and back.get("expiry") == 1850000000000 and "removedBy" not in back)
r = push1(OFFICE, "buses", "bus-6", {"docs": [dict(FIX, number="TEST/OF/3", expiry="soon")]})
check("a paper with no real expiry is refused", reasons(r) == ["a paper must have its number and the date it runs out"])

ONLY_PAPER = "the office may change only the Insurance paper of a bus that is in the list"
r = push1(OFFICE, "buses", "bus-none", {"regNo": "XX00TS0010", "docs": [NEW]})
check("the office cannot create a bus", reasons(r) == [ONLY_PAPER] and stored("buses", "bus-none")[0] is None)
r = push1(OFFICE, "buses", "bus-5", {"_deleted": True, "docs": [NEW]})
check("...nor delete one", reasons(r) == [ONLY_PAPER] and not stored("buses", "bus-5")[0].get("_deleted"))
server_write("buses", "bus-7", {"regNo": "XX00TS0007", "_deleted": True})
r = push1(OFFICE, "buses", "bus-7", {"regNo": "XX00TS0007", "docs": [NEW]})
check("...nor bring a deleted one back", reasons(r) == [ONLY_PAPER] and stored("buses", "bus-7")[0].get("_deleted") is True)

before = content(stored("meta", "garage")[0])
copy = drain(OFFICE, ["meta"])[("meta", "garage")]
check("(the office's copy of the garage row has no labour rate)", "labourRate" not in copy and copy.get("_redacted") is True)
r = push1(OFFICE, "meta", "garage", dict(copy, policyInsurer={"TEST/OF/1": "i1"}, labourRate=1, late="23:59", dailyRevenue=5,
                                         insurers=[{"id": "i1", "name": "Forged", "email": "forged@example.invalid"}]))
got = content(stored("meta", "garage")[0])
check("the office's insurer link lands, beside the links it left out", r["applied"] == 1
      and got.get("policyInsurer") == {"OLD/1": "i1", "TEST/OF/1": "i1"})
check("...no forged insurer address or setting does", {k: v for k, v in got.items() if k != "policyInsurer"}
      == {k: v for k, v in before.items() if k != "policyInsurer"})
r = push1(OFFICE, "meta", "garage", {"key": "garage", "policyInsurer": {"OLD/1": "i-new"},
                                     "insurers": [{"id": "i-new", "name": "Forged", "email": "forged@example.invalid"}]})
check("a link to an insurer only the body has is refused",
      reasons(r) == ["that insurer is not in the list; the owner or the supervisor adds one"])
r = push1(OFFICE, "meta", "garage", {"key": "garage", "policyInsurer": ["x"]})
check("links that are no links are refused by the claim mail's rule", reasons(r) == ["the policy links must be an object"])
r = push1(OFFICE, "meta", "garage", {"key": "garage", "_deleted": True})
check("the office cannot delete the garage row", reasons(r) == ["the office may change only which insurer a policy is with"])
r = push1(OFFICE, "meta", "seed", {"key": "seed", "policyInsurer": {}})
check("another row of that store is refused as before", reasons(r) == ["role may not write this store"])
check("...and the garage row is as it was", content(stored("meta", "garage")[0]) == got)
check("may_write still says no to both stores", not S.may_write("office", "buses") and not S.may_write("office", "meta"))
r = push1(SUP, "buses", "bus-5", {"regNo": "XX00TS0005", "odometer": 2000, "docs": []})
check("a supervisor's bus write is what it always was", r["applied"] == 1 and stored("buses", "bus-5")[0]["odometer"] == 2000)

print("\n5e. The office's copy as the device sends it for a policy save: `_redacted`, and `_insurancePart` beside it")
# The office is never sent a bus's crewPhone or the garage's money, so its copies are marked, and v2/sync.js sends a
# marked copy for a policy save alone. The marks must not reach the stored record, nor the gaps.
MARKS = {"_redacted": True, "_insurancePart": True}
MONEY = {"labourRate": 300, "latePenalty": 50, "dailyRevenue": 5000}
server_write("buses", "bus-8", {"regNo": "XX00TS0008", "crewPhone": "test", "odometer": 7, "docs": [dict(FIT)]})
marked_bus = dict(drain(OFFICE, ["buses"])[("buses", "bus-8")], docs=[dict(FIT), NEW], **MARKS)
marked_garage = dict(drain(OFFICE, ["meta"])[("meta", "garage")], policyInsurer={"TEST/MK/1": "i1"}, **MARKS)
check("(the copies lack what the office is not sent)", "crewPhone" not in marked_bus
      and not any(k in marked_garage for k in MONEY))
was_bus, was_garage = stored("buses", "bus-8"), stored("meta", "garage")
for who in MANAGERS:
    for st, rid, data, was in (("buses", "bus-8", marked_bus, was_bus), ("meta", "garage", marked_garage, was_garage)):
        r = push1(who, st, rid, data)
        check("the same marked copy of %s from the %s is refused, as it always was" % (st, who["role"]),
              reasons(r) == ["record is a redacted copy"] and stored(st, rid) == was)
r = push1(OFFICE, "buses", "bus-8", marked_bus)
got = stored("buses", "bus-8")[0]
check("from the office the paper lands, and only the paper", r["applied"] == 1 and not r["refused"]
      and content(got) == dict(content(was_bus[0]), docs=[FIT, NEW]))
check("...crewPhone kept, neither mark stored", got.get("crewPhone") == "test" and not any(k in got for k in MARKS))
r = push1(OFFICE, "meta", "garage", marked_garage)
got = stored("meta", "garage")[0]
check("the insurer link lands, and only the link", r["applied"] == 1 and not r["refused"]
      and content(got) == dict(content(was_garage[0]), policyInsurer=dict(was_garage[0]["policyInsurer"], **{"TEST/MK/1": "i1"})))
check("...the money fields kept, neither mark stored", {k: got.get(k) for k in MONEY} == MONEY
      and not any(k in got for k in MARKS))
check("a manager is sent both whole, with no mark", not any(k in d for k in MARKS for d in (
    drain(OWNER)[("buses", "bus-8")], drain(OWNER)[("meta", "garage")])))

print("\n5f. The office's save from an old copy: refused as stale when that paper or link was changed since, and only then")
SEEN = IR.SEEN
FULL = {"regNo": "XX00TS0020", "crewPhone": "test", "odometer": 10}
P1, P2 = ({"type": "Insurance", "number": "TEST/ST/%d" % n, "expiry": 1800000000000 + n} for n in (1, 2))
LATER_DAY, OTHER_DAY = 1830000000000, 1840000000000


def office_bus(rid="bus-20"):
    return drain(OFFICE, ["buses"])[("buses", rid)]


def fresh(docs, rid="bus-20"):
    """The bus as it is, and the copy of it the office's device then holds."""
    server_write("buses", rid, dict(FULL, docs=[dict(d) for d in docs]))
    return office_bus(rid)


def save(copy, docs, rid="bus-20"):
    """The office's policy save on `copy`: every paper as the copy has it, but those in `docs`."""
    keys = [d["number"] for d in docs]
    return push1(OFFICE, "buses", rid, dict(copy, _insurancePart=True,
                                            docs=[d for d in copy["docs"] if d["number"] not in keys] + docs))


def stale(r):
    return reasons(r) == ["stale"] and r["applied"] == 0


copy = fresh([P1, FIT])
check("(the office's copy says what its Insurance papers were; nobody else's does)", copy.get(SEEN) == {"TEST/ST/1": P1["expiry"]}
      and not any(SEEN in drain(w, ["buses"])[("buses", "bus-20")] for w in (OWNER, SUP, {"id": "u-x", "role": "driver"})))
push1(OWNER, "buses", "bus-20", dict(FULL, docs=[dict(P1, expiry=LATER_DAY), FIT]))
was = stored("buses", "bus-20")
r = save(copy, [dict(P1, expiry=OTHER_DAY)])
check("an expiry the owner has moved since: the office's is refused as stale, and the owner's stands",
      stale(r) and stored("buses", "bus-20") == was)
srv = (r["refused"][0].get("server") or {})
check("...the refusal carries the stored copy, as any stale refusal does",
      srv.get("rev") == was[1] and srv.get("updatedAt") == was[0]["updatedAt"] and srv.get("data", {}).get("docs") == was[0]["docs"])
check("...less what the office is not sent", srv["data"].get("_redacted") is True and "crewPhone" not in srv["data"])
check("...sent again as it is, it is refused again", stale(save(copy, [dict(P1, expiry=OTHER_DAY)])))
r = save(office_bus(), [dict(P1, expiry=OTHER_DAY)])
check("the same change from the copy as it is now lands", r["applied"] == 1 and papers("bus-20") == [dict(P1, expiry=OTHER_DAY), FIT])
check("...and so does an earlier day put back", save(office_bus(), [dict(P1)])["applied"] == 1
      and S.claim_mail.paper_in_force(stored("buses", "bus-20")[0])["expiry"] == P1["expiry"])

copy = fresh([P1, FIT])
push1(OWNER, "buses", "bus-20", dict(FULL, docs=[dict(P1, expiry=LATER_DAY), FIT]))
r = save(copy, [dict(P2)])
check("another policy added from that old copy lands, and the owner's newer expiry stays", r["applied"] == 1 and not r["refused"]
      and papers("bus-20") == [dict(P1, expiry=LATER_DAY), FIT, P2])

copy = fresh([P1, FIT])
for n in range(3):
    push1(SUP, "buses", "bus-20", dict(FULL, odometer=500 + n, docs=[dict(P1), dict(FIT, expiry=1900000000000 + n)]))
with contextlib.redirect_stdout(LOG):      # saved on the office's device before those edits, sent after them
    r = S.push([{"store": "buses", "id": "bus-20", "updatedAt": 1000, "data": dict(copy, docs=[dict(P1, expiry=LATER_DAY), FIT])}], OFFICE)
got = stored("buses", "bus-20")[0]
check("newer edits to the rest of the bus refuse nothing: the renewal lands", r["applied"] == 1 and not r["refused"]
      and got["docs"] == [dict(P1, expiry=LATER_DAY), dict(FIT, expiry=1900000000002)])
check("...and the newer odometer stays", got["odometer"] == 502 and got["crewPhone"] == "test")

NEWNO = {"type": "Insurance", "number": "TEST/ST/9", "expiry": P1["expiry"]}
GONE = dict(P1, ver=1, removedAt=5, removedBy="u-own")
copy = fresh([P1])
push1(OWNER, "buses", "bus-20", dict(FULL, docs=[GONE, NEWNO]))            # the owner corrected the number
was = stored("buses", "bus-20")
check("a number the owner has corrected since: a new expiry under the old number is stale",
      stale(save(copy, [dict(P1, expiry=LATER_DAY)])) and stored("buses", "bus-20") == was)
check("...and so is another correction of it", stale(save(copy, [dict(GONE, removedBy="u-office"), dict(NEWNO, number="TEST/ST/8")]))
      and stored("buses", "bus-20") == was)
r = save(copy, [dict(P2)])
check("...another policy lands, and the number he took off stays off", r["applied"] == 1 and papers("bus-20") == [GONE, NEWNO, P2])
copy = fresh([P1])
push1(OWNER, "buses", "bus-20", dict(FULL, docs=[dict(P1, expiry=LATER_DAY)]))
check("a number corrected on a paper whose expiry was moved since is stale", stale(save(copy, [GONE, NEWNO]))
      and papers("bus-20") == [dict(P1, expiry=LATER_DAY)])
copy = fresh([P1])
fix = [GONE, NEWNO]
check("(with nothing changed since, the correction lands)", save(copy, fix)["applied"] == 1
      and S.claim_mail.paper_in_force(stored("buses", "bus-20")[0]) == NEWNO)
was = stored("buses", "bus-20")
check("...and sent again after a lost answer it is no conflict", save(copy, fix)["applied"] == 1 and stored("buses", "bus-20") == was)
check("what the copy was is never stored", SEEN not in was[0])

# A copy the device got before copies said so: the row's own stamp decides, as for every other store.
old = dict(FULL, docs=[dict(P1)])
fresh([dict(P1, expiry=LATER_DAY)])
data = dict(old, docs=[dict(P1, expiry=OTHER_DAY)])
with contextlib.redirect_stdout(LOG):
    r = S.push([{"store": "buses", "id": "bus-20", "updatedAt": 1000, "data": data}], OFFICE)
check("a copy that does not say what it was, saved before the bus as stored: stale", stale(r)
      and papers("bus-20") == [dict(P1, expiry=LATER_DAY)])
r = push1(OFFICE, "buses", "bus-20", data)
check("...saved after it: it lands", r["applied"] == 1 and papers("bus-20") == [dict(P1, expiry=OTHER_DAY)])
r = push1(SUP, "buses", "bus-20", dict(FULL, docs=[dict(P1)], odometer=600, **{SEEN: {}}))
check("from a login that writes the whole bus the note is dropped", r["applied"] == 1
      and stored("buses", "bus-20")[0]["odometer"] == 600 and SEEN not in stored("buses", "bus-20")[0])

INS = [{"id": "i1", "name": "Test Insurer"}, {"id": "i2", "name": "Test Second"}, {"id": "i3", "name": "Test Third"}]
GARAGE = {"key": "garage", "labourRate": 300, "insurers": INS, "policyInsurer": {"A/1": "i1", "B/1": "i1"}}


def links(**change):
    return dict(GARAGE["policyInsurer"], **{k.replace("_", "/"): v for k, v in change.items()})


def office_garage():
    return drain(OFFICE, ["meta"])[("meta", "garage")]


def linked():
    return stored("meta", "garage")[0]["policyInsurer"]


server_write("meta", "garage", GARAGE)
copy = office_garage()
push1(OWNER, "meta", "garage", dict(GARAGE, policyInsurer=links(A_1="i2"), labourRate=350))
was = stored("meta", "garage")
r = push1(OFFICE, "meta", "garage", dict(copy, policyInsurer=links(A_1="i3")))
check("a link the owner has changed since: the office's is stale, and his stands", stale(r) and stored("meta", "garage") == was)
check("...the copy in the refusal without the garage's money", r["refused"][0]["server"]["data"].get("policyInsurer") == linked()
      and "labourRate" not in r["refused"][0]["server"]["data"])
r = push1(OFFICE, "meta", "garage", dict(copy, policyInsurer=links(B_1="i3", C_1="i1")))
check("other links from that old copy land, and his newer one stays", r["applied"] == 1 and linked() == {"A/1": "i2", "B/1": "i3", "C/1": "i1"})
check("...as does his labour rate, changed since", stored("meta", "garage")[0]["labourRate"] == 350)
r = push1(OFFICE, "meta", "garage", dict(office_garage(), policyInsurer=dict(linked(), **{"A/1": "i3"})))
check("from the copy as it is now, that link is changed", r["applied"] == 1 and linked()["A/1"] == "i3" and SEEN not in stored("meta", "garage")[0])
copy = office_garage()
server_write("meta", "garage", dict(GARAGE, insurers=INS[:2], policyInsurer=links(A_1="i2")))
r = push1(OFFICE, "meta", "garage", dict(copy, policyInsurer=dict(copy["policyInsurer"], **{"D/1": "i1"})))
check("an old link to an insurer taken off the list since does not hold up a new one", r["applied"] == 1
      and linked() == links(A_1="i2", D_1="i1"))

print("\n5g. A claim's old copy, pushed back whole with something else changed on it")
push1(SUP, "incidents", "inc-30", dict(INC))


def claim():
    return stored("claims", "cl-inc-30")[0]


def edit_claim(who, copy, at=None, **change):
    """`copy` with `change`, written on the device at `at` (now, unless said) and pushed."""
    if at is None:
        return push1(who, "claims", "cl-inc-30", dict(copy, **change))
    with contextlib.redirect_stdout(LOG):
        return S.push([{"store": "claims", "id": "cl-inc-30", "updatedAt": at, "data": dict(copy, **change)}], who)


push1(SUP, "claims", "cl-inc-30", {"incidentId": "inc-30", "notClaimSuggest": {"why": "Cheaper to repair"}})
first = {"incidentId": "inc-30", "notClaimSuggest": {"why": "Cheaper to repair"}}      # as the device wrote it
suggested = claim()
for name, at in (("after", None), ("before", suggested["updatedAt"] - 5)):
    server_write("claims", "cl-inc-30", suggested)
    r = edit_claim(OWNER, claim(), notClaimSuggest=None)
    check("(the owner clears it)", r["applied"] == 1 and claim().get("notClaimSuggest") is None)
    r = edit_claim(SUP, suggested, at=at, note="a surveyor's name")
    check("a supervisor's edit typed %s the clearing, on a copy that still has the suggestion: it lands, the suggestion does not" % name,
          r["applied"] == 1 and not r["refused"] and claim().get("note") == "a surveyor's name" and claim().get("notClaimSuggest") is None)
r = edit_claim(SUP, first)
check("the suggestion sent again after a lost answer does not come back either", claim().get("notClaimSuggest") is None)
r = edit_claim(SUP, claim(), notClaimSuggest={"why": "Cheaper to repair"})
check("a new one made after the clearing is taken, in the same words too", r["applied"] == 1 and claim()["notClaimSuggest"]["by"] == "u-sup"
      and claim()["notClaimSuggest"]["at"] > suggested["notClaimSuggest"]["at"])
check("...each suggestion and clearing in its server-written log", [e["what"] for e in claim()["suggestLog"]] == ["suggest", "clear", "suggest"])

draft = claim()
edit_claim(OWNER, draft, closed={"how": "notclaimed", "why": "Below the excess"})
marked = claim()
r = edit_claim(SUP, draft, note="typed on the draft")
check("a copy from before the owner marked it leaves the mark", r["applied"] == 1 and claim()["closed"] == marked["closed"]
      and claim()["note"] == "typed on the draft")
edit_claim(OWNER, claim(), closed=None, notClaimSuggest=None)
reopened = claim()
for who in (SUP, OWNER):
    r = edit_claim(who, marked, note="by the %s" % who["role"])
    check("the %s's copy from while it was marked, after it was reopened: the edit lands, neither mark nor suggestion returns" % who["role"],
          r["applied"] == 1 and not r["refused"] and claim()["note"] == "by the %s" % who["role"]
          and claim().get("closed") is None and claim().get("notClaimSuggest") is None)
edit_claim(OWNER, claim(), closed={"how": "notclaimed", "why": "No third party"})
marked = claim()
for who in (SUP, OWNER):
    r = edit_claim(who, reopened, note="again by the %s" % who["role"])
    check("the %s's copy from before it was marked again does not reopen it, and the edit lands" % who["role"],
          r["applied"] == 1 and not r["refused"] and claim()["note"] == "again by the %s" % who["role"] and claim()["closed"] == marked["closed"])
check("...its log says only what people did", [e["what"] for e in claim()["closeLog"]] == ["close", "reopen", "close"])

print("\n6. A claim closed as not claimed is not sent")
push1(SUP, "incidents", "inc-9", dict(INC))
NC = {"how": "notclaimed", "why": "Below the excess", "by": "u-forged", "at": 3}
r = push1(SUP, "claims", "cl-inc-9", {"incidentId": "inc-9", "closed": dict(NC)})
check("a supervisor marking it not claimed is refused, with the sentence",
      reasons(r) == ["only the owner can mark a claim not claimed; suggest it instead"]
      and stored("claims", "cl-inc-9")[0] is None)
r = push1(SUP, "claims", "cl-inc-9", {"incidentId": "inc-9", "notClaimSuggest": {"why": "Cheaper to repair", "by": "u-x"}})
sg = (stored("claims", "cl-inc-9")[0] or {}).get("notClaimSuggest") or {}
check("...the suggestion lands, by the token and at the server's clock",
      r["applied"] == 1 and sg.get("by") == "u-sup" and sg.get("at", 0) > 3 and sg.get("why") == "Cheaper to repair")
r = push1(OWNER, "claims", "cl-inc-9", {"incidentId": "inc-9", "closed": dict(NC)})
cl = stored("claims", "cl-inc-9")[0] or {}
check("(closed as not claimed through push, stamped by the token)",
      r["applied"] == 1 and cl.get("closed", {}).get("by") == "u-own" and cl["closed"].get("at", 0) > 3)
check("(...the suggestion kept beside it, for history)", cl.get("notClaimSuggest") == sg)
check("(...with one close in its server-written log)", [e.get("what") for e in cl.get("closeLog") or []] == ["close"])
with contextlib.redirect_stdout(LOG):
    st, body = S.claim_send(SUP_ME, {"incidentId": "inc-9", "draft": {}})
check("claimSend answers 409 not_claimed", st == 409 and body.get("code") == "not_claimed")
check("...with who closed it and when", body.get("by") == "u-own" and body.get("at") == cl["closed"]["at"])
check("...and nothing is written as sent", not (stored("claims", "cl-inc-9")[0] or {}).get("sentAt"))
with contextlib.redirect_stdout(LOG):
    st, pv = S.claim_preview(SUP_ME, {"incidentId": "inc-9", "draft": {}})
stoppers = pv.get("stoppers") or []
check("claimPreview lists not_claimed first", st == 200 and stoppers and stoppers[0].get("code") == "not_claimed")
check("...with who closed it and when", stoppers and stoppers[0].get("by") == "u-own"
      and stoppers[0].get("at") == cl["closed"]["at"])
for what, body in (("reopening it", {"closed": None}), ("deleting it, which would take the mark off too", {"_deleted": True})):
    r = push1(SUP, "claims", "cl-inc-9", dict(body, incidentId="inc-9"))
    check("a supervisor %s is refused" % what, reasons(r) == ["only the owner can reopen a claim marked not claimed"]
          and (stored("claims", "cl-inc-9")[0] or {}).get("closed") == cl["closed"])
# Reopened, it is an ordinary unsent claim again: the refusal is about the close and nothing else.
r = push1(OWNER, "claims", "cl-inc-9", {"incidentId": "inc-9", "closed": None})
with contextlib.redirect_stdout(LOG):
    st, body = S.claim_send(SUP_ME, {"incidentId": "inc-9", "draft": {}})
check("reopened, the same send goes on to the next check (mail not set)", r["applied"] == 1
      and st == 503 and body.get("code") == "mail_not_set")
with contextlib.redirect_stdout(LOG):
    st, pv = S.claim_preview(SUP_ME, {"incidentId": "inc-9", "draft": {}})
check("...and the preview no longer lists it", "not_claimed" not in [s.get("code") for s in pv.get("stoppers") or []])
# Its place in the order (contract §2.1): after the incident checks, before told_other_way.
server_write("claims", "cl-inc-404", {"incidentId": "inc-404", "closed": {"how": "notclaimed", "why": "x"}})
with contextlib.redirect_stdout(LOG):
    st, body = S.claim_send(SUP_ME, {"incidentId": "inc-404", "draft": {}})
check("an incident not on the server answers first", body.get("code") == "incident_not_on_server")
push1(SUP, "incidents", "inc-8", dict(INC))
server_write("claims", "cl-inc-8", {"incidentId": "inc-8", "toldOtherWayAt": S.now_ms() - 1000, "toldHow": "phone",
                                    "closed": {"how": "notclaimed", "why": "x", "by": "u-own", "at": 9}})
with contextlib.redirect_stdout(LOG):
    st, body = S.claim_send(SUP_ME, {"incidentId": "inc-8", "draft": {}})
check("not_claimed answers before told_other_way", body.get("code") == "not_claimed")

print("\nThe module's constants reached the server's tables as they are")
check("policies merges", "policies" in S._MERGE_STORES and "claimnotes" not in S._MERGE_STORES)
check("...refusing the typed fields as stale", tuple(S._MERGE_REFUSE.get("policies", ())) == IR.MERGE_REFUSE_POLICIES)
check("the replay rule sets the server stamps aside",
      tuple(S._REPLAY_STAMPED.get("policies", ())) == IR.REPLAY_STAMPED["policies"]
      and tuple(S._REPLAY_STAMPED.get("claimnotes", ())) == IR.REPLAY_STAMPED["claimnotes"]
      and all(f in S._REPLAY_STAMPED["claims"] for f in IR.CLAIM_REPLAY_EXTRA))

print("\nRESULT: " + ("ALL PASS" if not fails else "%d FAILED -> %s" % (len(fails), fails)))
sys.exit(1 if fails else 0)
