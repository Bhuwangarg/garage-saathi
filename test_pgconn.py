#!/usr/bin/env python3
"""What the Postgres connection does when a statement fails -- checked without a database.

Production runs on Postgres through `_PgConn`, and until now no test touched it at all: every suite here
runs on a SQLite file. So the one piece of the server that decides whether a failed write is reported or
quietly half-kept had never been exercised. This drives the real `_PgConn` over a stand-in for psycopg
that behaves the way Postgres does where it matters here: a statement that fails inside a transaction
loses the whole transaction, a dropped socket loses it too, and a statement that opens a transaction on
a dead socket loses nothing.

The server-bugs report of 17 Dec, D1: `execute()` met ANY failure by reconnecting and re-running only the
statement that failed. Whatever the transaction had written before it was thrown away with the old
connection, push() carried on, committed the rest and answered `applied: N`, and the phone cleared its
outbox. A deadlock between two containers, a connection Supabase dropped, or another request's bad
statement each lost the head of a push that said it had landed. A retry is only safe when nothing can
have been lost: the connection had no transaction open when the statement was sent, and it is the
connection that broke. Every other failure must reach the caller, with the transaction rolled back.

test_pg_live.py runs the same failures against a real Postgres where one is available.

    /usr/bin/python3 test_pgconn.py
"""
import os
import sys
import tempfile
import types

os.environ["DB_PATH"] = tempfile.mktemp(suffix=".db")
for _k in ("DATABASE_URL", "TURSO_URL", "TURSO_DATABASE_URL"):
    os.environ.pop(_k, None)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

FAILS = []


def check(label, cond):
    print("  %s  %s" % ("ok " if cond else "FAIL", label))
    if not cond:
        FAILS.append(label)


# --------------------------------------------------------------------------------------------------
# A stand-in for psycopg: only what _PgConn touches, behaving as libpq does for these cases.
class _Status:                     # psycopg.pq.TransactionStatus
    IDLE, ACTIVE, INTRANS, INERROR, UNKNOWN = 0, 1, 2, 3, 4


class OperationalError(Exception):
    pass


class DeadlockDetected(Exception):
    pass


class FakeConn:
    opened = []
    fail = None                    # fail(conn, sql) -> an exception to raise for this statement, or None

    def __init__(self):
        self.status = _Status.IDLE
        self.closed = False
        self.broken = False
        self.log = []
        FakeConn.opened.append(self)

    @property
    def info(self):
        return types.SimpleNamespace(transaction_status=_Status.UNKNOWN if self.closed else self.status)

    def cursor(self):
        return FakeCursor(self)

    def commit(self):
        if self.closed:
            raise OperationalError("the connection is closed")
        why = FakeConn.fail and FakeConn.fail(self, "COMMIT")
        if why:
            raise why
        self.log.append("COMMIT")
        self.status = _Status.IDLE

    def rollback(self):
        if self.closed:
            raise OperationalError("the connection is closed")
        self.log.append("ROLLBACK")
        self.status = _Status.IDLE

    def close(self):
        self.closed = True

    def drop(self):                # the server end went away: a broken connection is also a closed one
        self.closed = True
        self.broken = True


class FakeCursor:
    def __init__(self, conn):
        self.conn = conn
        self.rows = None

    def execute(self, sql, params=()):
        c = self.conn
        if c.closed:
            raise OperationalError("the connection is closed")
        why = FakeConn.fail and FakeConn.fail(c, sql)
        if why:
            if not c.closed:
                c.status = _Status.INERROR       # Postgres: the transaction is dead until rolled back
            raise why
        if c.status == _Status.INERROR:
            raise Exception("current transaction is aborted, commands ignored until end of transaction block")
        c.log.append(sql)
        c.status = _Status.INTRANS
        self.rows = [(1,)] if sql.startswith("SELECT") else None

    def fetchone(self):
        if self.rows is None:
            raise Exception("the last operation didn't produce a result")
        return self.rows[0] if self.rows else None

    def fetchall(self):
        if self.rows is None:
            raise Exception("the last operation didn't produce a result")
        return list(self.rows)


fake = types.ModuleType("psycopg")
fake.connect = lambda *a, **k: FakeConn()
fake.pq = types.SimpleNamespace(TransactionStatus=_Status)
sys.modules["psycopg"] = fake

import sync_server as S  # noqa: E402


def fresh():
    FakeConn.opened = []
    FakeConn.fail = None
    return S._PgConn("postgresql://stand-in")


def once(match, make, drop=False):
    """Fail the first statement that starts with `match`, once; drop the connection first if asked."""
    state = {"done": False}

    def fail(conn, sql):
        if state["done"] or not sql.startswith(match):
            return None
        state["done"] = True
        if drop:
            conn.drop()
        return make()
    return fail


def raised(fn):
    try:
        fn()
    except Exception as e:
        return e
    return None


print("A dropped connection between requests is reopened, and the statement runs once more")
pg = fresh()
first = FakeConn.opened[0]
FakeConn.fail = once("SELECT", lambda: OperationalError("server closed the connection unexpectedly"), drop=True)
err = raised(lambda: pg.execute("SELECT 1").fetchone())
check("the statement that met the dead socket does not fail the caller", err is None)
check("it ran on a new connection", len(FakeConn.opened) == 2 and FakeConn.opened[1].log == ["SELECT 1"])
check("the dead one is not used again", first.closed and first.log == [])

print("\nA connection that drops part-way through a transaction fails the caller")
pg = fresh()
pg.execute("INSERT INTO records VALUES ('bus-A')")
FakeConn.fail = once("INSERT INTO records VALUES ('bus-C')",
                     lambda: OperationalError("server closed the connection unexpectedly"), drop=True)
err = raised(lambda: pg.execute("INSERT INTO records VALUES ('bus-C')"))
check("the failure reaches the caller (bus-A went with the old connection)", isinstance(err, OperationalError))
check("bus-C was not re-run on a new connection as though nothing was lost",
      all("INSERT INTO records VALUES ('bus-C')" not in c.log for c in FakeConn.opened[1:]))
err = raised(lambda: pg.execute("SELECT 1").fetchone())
check("the next transaction starts cleanly on a fresh connection", err is None and not FakeConn.opened[-1].closed)

print("\nA statement Postgres refuses inside a transaction (a deadlock) fails the caller, rolled back")
pg = fresh()
conn = FakeConn.opened[0]
pg.execute("INSERT INTO records VALUES ('bus-P')")
FakeConn.fail = once("INSERT INTO records VALUES ('bus-Q')", lambda: DeadlockDetected("deadlock detected"))
err = raised(lambda: pg.execute("INSERT INTO records VALUES ('bus-Q')"))
check("the deadlock reaches the caller", isinstance(err, DeadlockDetected))
check("the transaction was rolled back, not abandoned on the connection", conn.log[-1] == "ROLLBACK"
      and conn.status == _Status.IDLE)
check("no second connection ran the tail of the batch", len(FakeConn.opened) == 1)
err = raised(lambda: pg.execute("SELECT 1"))
check("and the same connection serves the next transaction", err is None and conn.log[-1] == "SELECT 1")

print("\nA statement that fails on its own, with no transaction open, is reported, not re-run")
pg = fresh()
conn = FakeConn.opened[0]
FakeConn.fail = once("ALTER", lambda: Exception('column "nonce" of relation "loginfails" already exists'))
err = raised(lambda: pg.execute("ALTER TABLE loginfails ADD COLUMN nonce TEXT"))
check("the error reaches the caller", err is not None)
check("it was not sent a second time", len(FakeConn.opened) == 1 and conn.log.count("ROLLBACK") == 1)
check("the connection is usable straight after", raised(lambda: pg.execute("SELECT 1")) is None)

print("\nA commit that fails is reported, and the next transaction gets a working connection")
pg = fresh()
pg.execute("INSERT INTO records VALUES ('bus-A')")
FakeConn.fail = once("COMMIT", lambda: OperationalError("server closed the connection unexpectedly"), drop=True)
err = raised(pg.commit)
check("the failed commit reaches the caller", isinstance(err, OperationalError))
check("the next statement runs on a fresh connection", raised(lambda: pg.execute("SELECT 1")) is None
      and len(FakeConn.opened) == 2)

print("\nRESULT: " + ("ALL PASS" if not FAILS else "%d FAILED -> %s" % (len(FAILS), FAILS)))
sys.exit(1 if FAILS else 0)
