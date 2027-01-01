#!/usr/bin/env python3
"""Who may see the crew hazri, and who may close its month.

crew-hazri-contract.md §1, §11 "Who" and §14. The hazri is what salary is
counted from, so it reaches the owner, the supervisor and the crew manager and
no record of it reaches anybody else: /pull's SQL skips the store for them.

The server's write set is wired in a later slice (test_hazri_server.py holds
it), so assert_hazri_roles is called here on a dict of its own.

    /usr/bin/python3 test_hazri_perms.py
"""
import os
import sys
import tempfile
import time

os.environ["DB_PATH"] = tempfile.mktemp(suffix=".db")
os.environ.pop("ENABLE_DEMO_SEED", None)
for k in ("DATABASE_URL", "TURSO_URL", "TURSO_DATABASE_URL"):
    os.environ.pop(k, None)
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import sync_server as S  # noqa: E402
import v2_perms as P  # noqa: E402

fails = []
IN = ("owner", "supervisor", "crewmanager")
OUT = ("office", "store", "mechanic", "driver", "conductor")


def check(name, cond):
    print(("  ok  " if cond else " FAIL ") + name)
    if not cond:
        fails.append(name)


def server_write(rid, data):
    """A write by the server itself, which no push guard stands in front of."""
    with S._lock:
        c = S.db()
        rev = c.execute("SELECT COALESCE(MAX(rev),0) FROM records").fetchone()[0]
        S._upsert_record(c, "hazri", rid, data, S.now_ms(), rev)
        c.commit()
        c.close()


def actor(role):
    return {"id": "u-" + role, "role": role, "crewId": "c-" + role, "busId": "b-" + role}


print("The role truth table")
check("the hazri's readers are exactly owner, supervisor and crew manager",
      P.read_roles("hazri") == P.HAZRI_ROLES == set(IN))
check("every role the server knows is in one of the two lists", set(S.ALL_ROLES) == set(IN + OUT))
for r in IN + OUT + (None,):
    check("%-11s may_hazri is %s" % (r, r in IN), P.may_hazri(r) is (r in IN))
    check("%-11s may_close_hazri is %s" % (r, r == "owner"), P.may_close_hazri(r) is (r == "owner"))

print("\nThe read boundary, through pull()")
# Last night by the hazri's own clock (IST, less six hours), so no send window can be why a row is missing.
night = time.strftime("%Y-%m-%d", time.gmtime(S.now_ms() / 1000 - 1800 - 86400))
SEEDED = {"hn-" + night, "hm-" + night[:7], "hz-" + night + "-c-arun"}
for rid in sorted(SEEDED):
    server_write(rid, {"id": rid})


def hazri_ids(got):
    return {r["id"] for r in got["records"] if r["store"] == "hazri"}


for r in OUT:
    a = actor(r)
    check("%-11s /pull's SQL skips the store" % r, "hazri" in S._never_for(a))
    check("%-11s pull() brings no hazri record" % r, not hazri_ids(S.pull(0, actor=a)))
    check("%-11s asking for the store by name brings none" % r,
          not hazri_ids(S.pull(0, actor=a, only=["hazri"])))
for r in IN:
    a = actor(r)
    check("%-11s pull() brings the night, the month and the entry" % r, hazri_ids(S.pull(0, actor=a)) == SEEDED)
    check("%-11s ...and so does asking by name" % r, hazri_ids(S.pull(0, actor=a, only=["hazri"])) == SEEDED)

print("\nThe sets cannot drift apart")


def refused(write=None):
    """The message assert_hazri_roles raised with, or "" when it passed."""
    try:
        P.assert_hazri_roles({"hazri": set(P.HAZRI_ROLES)} if write is None else write)
    except RuntimeError as e:
        return str(e)
    return ""


def with_row(table, value):
    """refused() with table["hazri"] = value, the table put back as it was."""
    had, old = "hazri" in table, table.get("hazri")
    table["hazri"] = value
    try:
        return refused()
    finally:
        if had:
            table["hazri"] = old
        else:
            del table["hazri"]


check("a correct write set passes", refused() == "")
check("a writer the read table does not name is refused",
      "WRITE_ROLES[hazri]" in refused({"hazri": set(P.HAZRI_ROLES) | {"office"}}))
check("no write set at all is refused", "WRITE_ROLES[hazri]" in refused({}))
check("a read row widened to every role is refused",
      "STORE_READ_ROLES[hazri]" in with_row(P.STORE_READ_ROLES, P.ALL_ROLES))
# Each row names a role that reads already, so only the rule about the table itself can catch it.
for name, value in (("V1_COMPAT_READ", frozenset({"owner"})),
                    ("OWN_ROWS_ONLY", ("crewId", frozenset({"crewmanager"}))),
                    ("OWN_ROWS_MEMBER", frozenset({"crewmanager"})),
                    ("FIELD_REDACT", ("reason",))):
    check("hazri named in %s is refused" % name, name in with_row(getattr(P, name), value))
closers = P.HAZRI_CLOSERS
P.HAZRI_CLOSERS = closers | {"office"}
try:
    check("a closer who cannot read the hazri is refused", "HAZRI_CLOSERS" in refused())
finally:
    P.HAZRI_CLOSERS = closers
check("and everything is as it was afterwards", refused() == "")

print("\nThe read-scope digest: who rewinds after the deploy")
now_dig = {r: P.read_scope_digest(r) for r in P.ALL_ROLES}
row = P.STORE_READ_ROLES.pop("hazri")
try:
    was_dig = {r: P.read_scope_digest(r) for r in P.ALL_ROLES}
finally:
    P.STORE_READ_ROLES["hazri"] = row
for r in IN:
    check("%-11s digest moves" % r, now_dig[r] != was_dig[r])
for r in sorted(set(P.ALL_ROLES) - set(IN)):
    check("%-11s digest does not move" % r, now_dig[r] == was_dig[r])

print("\nRESULT: %s" % ("ALL PASS" if not fails else "%d FAILED" % len(fails)))
sys.exit(1 if fails else 0)
