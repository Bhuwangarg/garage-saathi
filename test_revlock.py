#!/usr/bin/env python3
"""Every rev the server hands out is taken under one lock that all containers share.

The server-bugs report of 17 Dec, D4 (LIVE-ISSUES 3): each write read MAX(rev) under _lock, and _lock is
per process while production is several containers on one Postgres. Two containers writing at once gave
two rows the same rev, and a device that pulled in between moved its cursor past that rev and never
received the second row. Every write now gets its base rev from _base_rev(c), which on Postgres first
takes an advisory lock that is held until the transaction ends.

Checked here without a database: what _base_rev sends and in what order, that SQLite is left as it was,
and that nothing else in the server reads MAX(rev) to hand out a rev, so a write added later cannot get
round the lock by copying the old line. test_pg_live.py runs two containers on a real Postgres.

And a sign-in does not wait for that lock beyond a moment (review of 18 Dec, R2-3). Its time goes on the
login's roster record, which takes a rev, so a sign-in waited out another container's push, and, behind a
push of its own container holding _lock while it waited, so did counting its attempt. On Postgres its time
is committed to the users table first, the roster stamp waits LOGIN_STAMP_WAIT_MS at most (SET LOCAL
lock_timeout, never 0), and the login counters take their own advisory locks without _lock.

    /usr/bin/python3 test_revlock.py
"""
import ast
import os
import sqlite3
import sys
import tempfile
import threading
import time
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


base_rev = getattr(S, "_base_rev", None)

print("On Postgres: the lock first, then MAX(rev), in two statements")


class _Recorder(S._PgConn):
    """A _PgConn that records what it is sent and answers 41 to everything."""

    def __init__(self):
        self.sent = []

    def execute(self, sql, params=()):
        self.sent.append(sql)
        return types.SimpleNamespace(fetchone=lambda: (41,))


pg = _Recorder()
try:
    got = base_rev(pg) if base_rev else None
except Exception as e:
    got = e
check("it returns MAX(rev)", got == 41, "got %r" % (got,))
check("the first statement takes the advisory lock, and does nothing else",
      len(pg.sent) == 2 and pg.sent[0].startswith("SELECT pg_advisory_xact_lock(") and "MAX(" not in pg.sent[0],
      "sent %r" % pg.sent)
check("a transaction lock, released by the commit, not a session lock left on a pooled connection",
      bool(pg.sent) and "pg_advisory_xact_lock(" in pg.sent[0])
check("with it, for that transaction only, Postgres is told to end one that stands silent for a minute: a container stopped "
      "in the middle of a write does not hold up every other one until somebody finds it",
      bool(pg.sent) and "set_config('idle_in_transaction_session_timeout', '60000', true)" in pg.sent[0], "sent %r" % pg.sent[:1])
check("MAX(rev) is read in the statement after it", pg.sent[1:] == ["SELECT COALESCE(MAX(rev),0) FROM records"],
      "sent %r" % pg.sent)

print("\nOn SQLite: MAX(rev), and no lock statement")
lite = sqlite3.connect(":memory:")
lite.execute("CREATE TABLE records(store TEXT, id TEXT, data TEXT, updatedAt BIGINT, rev BIGINT)")
lite.execute("INSERT INTO records VALUES('buses', 'bus-A', '{}', 1, 7)")
try:
    got = base_rev(lite) if base_rev else None
except Exception as e:
    got = e
check("it returns MAX(rev)", got == 7, "got %r" % (got,))

print("\nNothing else in the server reads MAX(rev) to hand out a rev")
src = open(os.path.join(HERE, "sync_server.py")).read()
tree = ast.parse(src)
funcs = [(f.lineno, f.end_lineno, f.name) for f in ast.walk(tree) if isinstance(f, (ast.FunctionDef, ast.AsyncFunctionDef))]
readers = {}
for n in ast.walk(tree):
    if isinstance(n, ast.Constant) and isinstance(n.value, str):
        sql = n.value.upper()
        # The COUNT(*), MAX(rev) pairs are cache keys: they notice a change, they hand nothing out.
        if sql.lstrip().startswith("SELECT") and "MAX(REV)" in sql and "COUNT(" not in sql:
            inner = [f for f in funcs if f[0] <= n.lineno <= f[1]]
            name = min(inner, key=lambda f: f[1] - f[0])[2] if inner else "<module>"
            readers.setdefault(name, []).append(n.lineno)
check("only _base_rev, and pull() for the bound of its page", sorted(readers) == ["_base_rev", "pull"],
      "MAX(rev) is read in: %s" % ", ".join("%s (line %s)" % (k, ",".join(map(str, v))) for k, v in sorted(readers.items())))

print("\nA sign-in waits a moment at most for the lock, to put its time on the roster (review of 18 Dec, R2-3)")


class _SignIn(S._PgConn):
    """A _PgConn that answers a sign-in's statements, and refuses the rev lock as Postgres does when
    lock_timeout runs out on it: another container's push holds it."""

    def __init__(self, row):
        self.sent, self.row = [], row

    def execute(self, sql, params=()):
        self.sent.append(sql)
        if sql.startswith("SELECT pg_advisory_xact_lock(%d)" % S._REV_LOCK):
            self.sent.append("ROLLBACK")            # _PgConn rolls a failed statement's transaction back
            raise RuntimeError("canceling statement due to lock timeout")
        return types.SimpleNamespace(fetchone=lambda: self.row, fetchall=lambda: [self.row])

    def commit(self):
        self.sent.append("COMMIT")

    def rollback(self):
        self.sent.append("ROLLBACK")

    def close(self):
        self.commit()

    def put_down(self, leaving=False):
        pass                                        # it has no pool to hand anything back to


pin, salt = S.random_pin(), "5a" * 16
sign_in = _SignIn(("u-r23", "R Two Three", "mechanic", salt, S.hash_pin(salt, pin)))
was = (S._USE_PG, S._PG_CONN, S._SCHEMA_OK)
S._USE_PG, S._PG_CONN, S._SCHEMA_OK = True, sign_in, True
try:
    try:
        got = S.do_login("u-r23", pin)
    except Exception as e:
        got = e
finally:
    S._USE_PG, S._PG_CONN, S._SCHEMA_OK = was
sent = sign_in.sent
at = {k: next((i for i, s in enumerate(sent) if s.startswith(k)), None)
      for k in ("UPDATE users SET last_login", "SET LOCAL lock_timeout", "SELECT pg_advisory_xact_lock(%d)" % S._REV_LOCK)}
at["SELECT pg_advisory_xact_lock("] = at.pop("SELECT pg_advisory_xact_lock(%d)" % S._REV_LOCK)
check("the sign-in is answered, with a token, though the lock was not to be had",
      isinstance(got, dict) and bool(got.get("token")), "got %r" % (got,))
check("its time was committed to the users table before the lock was asked for",
      None not in at.values() and "COMMIT" in sent[at["UPDATE users SET last_login"]:at["SELECT pg_advisory_xact_lock("]],
      "sent %r" % sent)
check("the wait for the lock is bounded in the lock's own transaction (SET LOCAL, no commit between), so no "
      "later write on the connection inherits it",
      None not in at.values() and at["SET LOCAL lock_timeout"] < at["SELECT pg_advisory_xact_lock("]
      and "COMMIT" not in sent[at["SET LOCAL lock_timeout"]:at["SELECT pg_advisory_xact_lock("]]
      and not any(s.startswith("SET lock_timeout") for s in sent), "sent %r" % sent)
bound = getattr(S, "LOGIN_STAMP_WAIT_MS", None)
check("and the bound is a moment, not a push's worth: %r ms" % bound, isinstance(bound, int) and 0 < bound <= 250)

# Waiting for the process's write lock can use up the whole bound; what is left for the rev lock must still be
# one. lock_timeout 0 is no bound at all to Postgres, and a negative one is refused, so the stamp went unsent.
sign_in = _SignIn(("u-r23", "R Two Three", "mechanic", salt, S.hash_pin(salt, pin)))
ticks, real_clock = iter([1000.0]), S.time.monotonic
S._USE_PG, S._PG_CONN, S._SCHEMA_OK = True, sign_in, True
S.time.monotonic = lambda: next(ticks, 1000.5)      # the write lock came half a second later
try:
    try:
        S.do_login("u-r23", pin)
    except Exception:
        pass
finally:
    S.time.monotonic = real_clock
    S._USE_PG, S._PG_CONN, S._SCHEMA_OK = was
bounds = [s for s in sign_in.sent if s.startswith("SET LOCAL lock_timeout")]
check("with the whole bound spent on the write lock, the rev lock still gets one: %s" % bounds,
      len(bounds) == 1 and int(bounds[0].rsplit("=", 1)[1]) >= 1, "sent %r" % sign_in.sent)

# A push in this process holds _lock while it waits for the rev lock (another container's push holds that), so
# no step of a sign-in may wait for _lock either: counting the attempt, the stamp, clearing the count.
sign_in = _SignIn(("u-r23", "R Two Three", "mechanic", salt, S.hash_pin(salt, pin)))
held, done = threading.Event(), threading.Event()


def _push_here():
    with S._lock:
        held.set()
        done.wait(10)


pusher = threading.Thread(target=_push_here)
pusher.start()
held.wait(10)
S._USE_PG, S._PG_CONN, S._SCHEMA_OK = True, sign_in, True
t0 = time.monotonic()
wait = None
try:
    try:
        wait = S.reserve_attempt("u-r23", "10.0.0.9", "n-r23")
        got = S.do_login("u-r23", pin)
        S.release_attempt("u-r23", "10.0.0.9", "n-r23")
    except Exception as e:
        got = e
finally:
    took = time.monotonic() - t0
    S._USE_PG, S._PG_CONN, S._SCHEMA_OK = was
    done.set()
    pusher.join(10)
sent = sign_in.sent
check("beside a push of its own process holding the write lock, the sign-in is answered in %.0f ms" % (took * 1000),
      wait == 0 and isinstance(got, dict) and bool(got.get("token")) and took < 1.0,
      "waited %r, got %r after %.2f s" % (wait, got, took))
check("  ...the attempt counted under the account's and the address's own locks, and the count cleared",
      sum(1 for s in sent if s.startswith("SELECT pg_advisory_xact_lock(%d, hashtext(" % S._LOGIN_LOCK_USER)) == 1
      and sum(1 for s in sent if s.startswith("INSERT INTO loginfails")) == 2
      and any(s.startswith("DELETE FROM loginfails WHERE k=?") for s in sent), "sent %r" % sent)
check("  ...its time committed to the users table, and no rev asked for without the write lock",
      any(s.startswith("UPDATE users SET last_login") for s in sent) and "COMMIT" in sent
      and not any(s.startswith("SELECT pg_advisory_xact_lock(%d)" % S._REV_LOCK) for s in sent), "sent %r" % sent)

print("\nRESULT: " + ("ALL PASS" if not FAILS else "%d FAILED -> %s" % (len(FAILS), FAILS)))
sys.exit(1 if FAILS else 0)
