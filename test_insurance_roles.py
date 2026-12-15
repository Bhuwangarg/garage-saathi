#!/usr/bin/env python3
"""The insurance tracker's read boundary and its server wiring.

insurance-tracker-contract.md §3 (who receives `policies` and `claimnotes`),
§2.1 (`not_claimed` on the two claim routes), §5.2 (a correction's two records)
and §6 (the rules, wired through push). The rules themselves are
test_insurance_rules.py's; this file holds the parts that need the server:

  * The two stores reach the owner and the supervisor and nobody else, and
    /pull's SQL skips both for everybody else rather than reading and
    redacting them. A policy carries a premium and the policy PDF's link; a
    follow-up carries what an insurer said about money.
  * The bus's Insurance paper did NOT move: a driver still receives the number,
    the expiry and the picture, which is what they show at a police check.
  * The sets cannot drift quietly: a widened read or write set refuses the
    import and turns /health's permsOk false.
  * Every new rule is reached through push(), not only callable.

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
OTHERS = ["crewmanager", "office", "store", "mechanic", "driver", "conductor"]
LOG = io.StringIO()


def check(name, cond):
    print(("  ok  " if cond else " FAIL ") + name)
    if not cond:
        fails.append(name)


_clock = {"t": S.now_ms()}


def push(actor, records):
    """One push of [(store, id, data), ...], each a little later than the last, as a device's outbox sends them."""
    out = []
    for store, rid, data in records:
        # Never behind the clock a server write was stamped with, or the push would lose as stale.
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


print("1. Owner and supervisor only, and the query skips both stores for everybody else")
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
for a in MANAGERS:
    got = drain(a)
    check("%-11s receives the policy, the mark and the note" % a["role"], SEEDED <= set(got))
    check("  %-9s ...whole: the PDF link and the premium included" % a["role"],
          got.get(("policies", "po-bus-1-2027-03-31"), {}).get("premium") == 41000
          and got.get(("policies", "po-bus-1-2027-03-31"), {}).get("pdf"))
    page = S.pull(0, actor=a, only=["policies", "claimnotes"])
    check("  %-9s ...and by name" % a["role"], SEEDED <= {(r["store"], r["id"]) for r in page["records"]})

print("\n2. The Insurance paper's boundary did not move")
for role in ("driver", "conductor", "mechanic"):
    bus = drain({"id": "u-" + role, "role": role}).get(("buses", "bus-1")) or {}
    check("a %-9s still receives the bus's Insurance paper whole (number, expiry, picture)" % role,
          (bus.get("docs") or [None])[0] == PAPER)

print("\n3. One set, named once")
check("read_roles(policies) is exactly owner and supervisor", P.read_roles("policies") == {"owner", "supervisor"})
check("...and is INSURANCE_ROLES", P.read_roles("policies") == P.INSURANCE_ROLES)
check("STORE_READ_ROLES[policies] is INSURANCE_ROLES", P.STORE_READ_ROLES["policies"] == P.INSURANCE_ROLES)
check("may_insure: owner and supervisor, nobody else",
      [r for r in P.ALL_ROLES if P.may_insure(r)] == [r for r in P.ALL_ROLES if r in ("owner", "supervisor")])
check("the policy writers are the readers", set(S.WRITE_ROLES["policies"]) == set(P.INSURANCE_ROLES))
check("read_roles(claimnotes) is the claim drafters", P.read_roles("claimnotes") == set(P.CLAIM_DRAFTERS))
check("a follow-up's writers are the claim's writers, one set object",
      S.WRITE_ROLES["claimnotes"] is S.WRITE_ROLES["claims"])
for table in ("V1_COMPAT_READ", "OWN_ROWS_ONLY", "OWN_ROWS_MEMBER", "FIELD_REDACT"):
    check("policies is in no %s row" % table, "policies" not in getattr(P, table))
check("/health's permsOk holds", S.perms_ok())
# The read-scope digest moves for the two roles that gained the stores and for nobody else, so roughly a hundred
# devices do not rewind their cursors after the deploy (contract §3).
_now_dig = {r: P.read_scope_digest(r) for r in P.ALL_ROLES}
_saved = {k: P.STORE_READ_ROLES.pop(k) for k in ("policies", "claimnotes")}
try:
    _was_dig = {r: P.read_scope_digest(r) for r in P.ALL_ROLES}
finally:
    P.STORE_READ_ROLES.update(_saved)
check("the read-scope digest moves for owner and supervisor",
      all(_now_dig[r] != _was_dig[r] for r in ("owner", "supervisor")))
check("...and for none of the six others", all(_now_dig[r] == _was_dig[r] for r in OTHERS))

print("\n4. Drift is loud")
_w = S.WRITE_ROLES["policies"]
S.WRITE_ROLES["policies"] = set(_w) | {"office"}
try:
    check("an office policy writer: assert_insurance_roles raises", raises(lambda: P.assert_insurance_roles(S.WRITE_ROLES)))
    check("...and /health's permsOk is false", S.perms_ok() is False)
finally:
    S.WRITE_ROLES["policies"] = _w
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
    r = push1({"id": "u-" + role, "role": role}, "policies", "off-bus-2", {"kind": "off", "busId": "bus-2", "on": False})
    check("a %s's push to policies is refused by role" % role, reasons(r) == ["role may not write this store"])
    r = push1({"id": "u-" + role, "role": role}, "claimnotes", "cn-x" + role, {"text": "x"})
    check("  ...and to claimnotes" , reasons(r) == ["role may not write this store"])
check("nothing a refused login pushed was stored", stored("policies", "off-bus-2")[0] is None)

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

print("\n5c. A term corrected away and back again: A -> B -> A")
# The way back writes A's id again, over A's tombstone. A tombstone is the device's whole copy of the term plus
# `_deleted` and `correctedTo` (v2/db.js softDel), and the merge carried whatever the new body left out from it -- so
# the revived term came back saying it had been corrected to B, which is what marks a term as history.
SUP2 = {"id": "u-sup2", "role": "supervisor"}


def term(bus, expiry, **extra):
    return dict({"kind": "policy", "busId": bus, "number": "TEST/R/1", "expiry": expiry}, **extra)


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

print("\n6. A claim closed as not claimed is not sent")
push1(SUP, "incidents", "inc-9", dict(INC))
r = push1(SUP, "claims", "cl-inc-9", {"incidentId": "inc-9", "closed": {"how": "notclaimed", "why": "Below the excess",
                                                                       "by": "u-forged", "at": 3}})
cl = stored("claims", "cl-inc-9")[0] or {}
check("(closed as not claimed through push, stamped by the token)",
      r["applied"] == 1 and cl.get("closed", {}).get("by") == "u-sup" and cl["closed"].get("at", 0) > 3)
check("(...with one close in its server-written log)", [e.get("what") for e in cl.get("closeLog") or []] == ["close"])
with contextlib.redirect_stdout(LOG):
    st, body = S.claim_send(SUP_ME, {"incidentId": "inc-9", "draft": {}})
check("claimSend answers 409 not_claimed", st == 409 and body.get("code") == "not_claimed")
check("...with who closed it and when", body.get("by") == "u-sup" and body.get("at") == cl["closed"]["at"])
check("...and nothing is written as sent", not (stored("claims", "cl-inc-9")[0] or {}).get("sentAt"))
with contextlib.redirect_stdout(LOG):
    st, pv = S.claim_preview(SUP_ME, {"incidentId": "inc-9", "draft": {}})
stoppers = pv.get("stoppers") or []
check("claimPreview lists not_claimed first", st == 200 and stoppers and stoppers[0].get("code") == "not_claimed")
check("...with who closed it and when", stoppers and stoppers[0].get("by") == "u-sup"
      and stoppers[0].get("at") == cl["closed"]["at"])
# Reopened, it is an ordinary unsent claim again: the refusal is about the close and nothing else.
r = push1(SUP, "claims", "cl-inc-9", {"incidentId": "inc-9", "closed": None})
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
