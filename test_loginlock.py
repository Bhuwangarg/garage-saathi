#!/usr/bin/env python3
"""The PIN lockout holds across containers: on Postgres, a login takes its account's lock and its
address's lock before it counts anything.

The server-bugs report of 17 Dec, S5: reserve_attempt counts the failures in the window and records this
attempt as one step under _lock, and _lock is per process. Several containers take logins, so a burst of
wrong PINs sent at once passed the count in each of them before any had written its failure: 6 to 9 PINs
were checked against a limit of 5. On Postgres reserve_attempt now first takes an advisory lock for the
account and then one for the address, both held until it commits.

Checked here without a database: what reserve_attempt sends on Postgres, in what order, and that SQLite
still locks an account after MAX_FAILS. test_pg_live.py sends the bursts to six servers on a real Postgres.

    /usr/bin/python3 test_loginlock.py
"""
import os
import sys
import tempfile
import types

HERE = os.path.dirname(os.path.abspath(__file__))
os.environ["DB_PATH"] = tempfile.mktemp(suffix=".db")
for _k in ("DATABASE_URL", "TURSO_URL", "TURSO_DATABASE_URL"):
    os.environ.pop(_k, None)
sys.path.insert(0, HERE)

import sync_server as S  # noqa: E402

FAILS = []


def check(label, cond, detail=""):
    print("  %s  %s" % ("ok " if cond else "FAIL", label))
    if not cond:
        if detail:
            print("        " + detail)
        FAILS.append(label)


class _Recorder(S._PgConn):
    """A _PgConn that records what it is sent; every query finds nothing."""

    def __init__(self):
        self.sent = []

    def execute(self, sql, params=()):
        self.sent.append((" ".join(sql.split()), tuple(params)))
        return types.SimpleNamespace(fetchone=lambda: None, fetchall=lambda: [])

    def commit(self):
        self.sent.append(("COMMIT", ()))

    def close(self):
        pass


print("On Postgres: the account's lock, then the address's, before anything is counted")
pg = _Recorder()
real_db, S.db = S.db, lambda: pg
try:
    wait = S.reserve_attempt("u-m1", "10.0.0.7", "attempt-1")
except Exception as e:
    wait = e
finally:
    S.db = real_db
sent = pg.sent
locks = [(n, sql, params) for n, (sql, params) in enumerate(sent) if "pg_advisory_xact_lock(" in sql]
counted = min([n for n, (sql, _) in enumerate(sent) if "loginfails" in sql] or [len(sent)])
check("the attempt is let through (nothing counted yet)", wait == 0, "got %r" % (wait,))
check("two transaction locks, one keyed on the account and one on the address",
      [p for _, _, p in locks] == [("u:u-m1",), ("ip:10.0.0.7",)] and all("hashtext(" in s for _, s, _ in locks),
      "sent %r" % sent)
check("both taken before loginfails is touched at all", len(locks) == 2 and all(n < counted for n, _, _ in locks),
      "sent %r" % sent)
check("the account's first, then the address's, each in a key space of its own",
      len(locks) == 2 and locks[0][1] != locks[1][1], "sent %r" % sent)
check("held to the commit that records the attempt", bool(sent) and sent[-1][0] == "COMMIT"
      and any(s.startswith("INSERT INTO loginfails") for s, _ in sent), "sent %r" % sent)

print("\nOn SQLite: the lockout is as it was")
S.db().close()
waits = [S.reserve_attempt("u-m2", "10.0.0.8", "attempt-%d" % n) for n in range(S.MAX_FAILS + 1)]
check("%d wrong PINs are let through, and the next is told to wait" % S.MAX_FAILS,
      waits[:S.MAX_FAILS] == [0] * S.MAX_FAILS and waits[-1] > 0, "waits %r" % waits)

print("\nRESULT: " + ("ALL PASS" if not FAILS else "%d FAILED -> %s" % (len(FAILS), FAILS)))
sys.exit(1 if FAILS else 0)
