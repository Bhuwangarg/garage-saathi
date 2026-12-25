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

The review of 18 Dec, R2-6: on `python sync_server.py` every request that overlaps another opens a
connection of its own, and nothing bounded how many. 24 polls at once opened 13 new Postgres sessions, and
each is one of the client slots Supabase limits. The process now holds MAX_OPEN at most, and one besides
for the request that has _lock; a request past that waits for one to be handed back. A wait like that must
never be a deadlock (a request holding _lock, waiting for a connection held by requests waiting for _lock)
and must never shrink for good (a thread that ends without handing its connection back).

The review of 22 Dec, SRV-2: that bound gave way when it was needed. A request held its connection from its
first statement to its end, so a write that stood still for 20 s had one waiting behind it for every phone
that asked, and each that had waited 5 s opened one more: 97 of the database's 100 connections in 12 s, and
answers of 500. Now a connection is held for a transaction and not for a request, whoever queues for _lock
holds none, and the bound is one: a request that finds none free in WAIT_SEC is answered 503.

    /usr/bin/python3 test_pgconn.py
"""
import os
import sys
import tempfile
import threading
import time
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
        if c.status == _Status.INERROR and not (sql.startswith("ROLLBACK TO SAVEPOINT ") and "SAVEPOINT " + sql.split()[-1] in c.log):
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

print("\nA statement that may fail (a line of the change log) does not take the transaction it stands in with it")
pg = fresh()
conn = FakeConn.opened[0]
pg.execute("INSERT INTO records VALUES ('bus-S')")
FakeConn.fail = once("INSERT INTO changelog VALUES ('2')", lambda: Exception('relation "changelog" does not exist'))
err = raised(lambda: pg.aside([("INSERT INTO changelog VALUES ('1')", ()), ("INSERT INTO changelog VALUES ('2')", ())]))
check("the caller is told", err is not None and "changelog" in str(err))
check("the transaction is still open, back where it stood before the log", conn.status == _Status.INTRANS
      and conn.log[-1] == "ROLLBACK TO SAVEPOINT aside" and "ROLLBACK" not in conn.log)
err = raised(lambda: (pg.execute("INSERT INTO records VALUES ('bus-T')"), pg.commit()))
check("and what it is about is committed", err is None and conn.log[0] == "INSERT INTO records VALUES ('bus-S')"
      and conn.log[-2:] == ["INSERT INTO records VALUES ('bus-T')", "COMMIT"])
FakeConn.fail = None
pg.execute("INSERT INTO records VALUES ('bus-U')")
pg.aside([("INSERT INTO changelog VALUES (?)", ("3",))])
check("when nothing fails the savepoint is let go", conn.log[-2:] == ["INSERT INTO changelog VALUES (%s)", "RELEASE SAVEPOINT aside"])
FakeConn.fail = once("INSERT INTO changelog VALUES ('4')", lambda: OperationalError("server closed the connection unexpectedly"), drop=True)
err = raised(lambda: pg.aside([("INSERT INTO changelog VALUES ('4')", ())]))
gone = raised(pg.commit)
check("a connection that broke there fails the commit: the phone hears it and sends again",
      isinstance(err, OperationalError) and isinstance(gone, OperationalError))

# The two statements round the log's lines can fail as well. Set with execute(), a savepoint that failed ended the
# transaction, and the commit after it stored nothing and said nothing (review of 22 Dec).
pg = fresh()
conn = FakeConn.opened[0]
pg.execute("INSERT INTO records VALUES ('bus-V')")
FakeConn.fail = once("SAVEPOINT aside", lambda: Exception("out of shared memory"))
err = raised(lambda: pg.aside([("INSERT INTO changelog VALUES ('5')", ())]))
gone = raised(pg.commit)
check("a savepoint that cannot be set fails the commit: nothing is called stored that is not", err is not None and gone is not None
      and "COMMIT" not in conn.log and conn.log[-1] == "ROLLBACK")
check("and the connection serves the next transaction", raised(lambda: (pg.execute("SELECT 1"), pg.commit())) is None)
pg = fresh()
conn = FakeConn.opened[0]
pg.execute("INSERT INTO records VALUES ('bus-W')")
FakeConn.fail = once("RELEASE SAVEPOINT aside", lambda: Exception("out of shared memory"))
err = raised(lambda: pg.aside([("INSERT INTO changelog VALUES ('6')", ())]))
check("one that cannot be let go is gone back to, and what the log is about is committed", err is not None
      and raised(pg.commit) is None and conn.log[-2:] == ["ROLLBACK TO SAVEPOINT aside", "COMMIT"] and "ROLLBACK" not in conn.log)
FakeConn.fail = None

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


# --------------------------------------------------------------------------------------------------
# One request's work is its own. `python sync_server.py` serves each request on its own thread, and
# every thread used to share the process's one connection: a request's close() (a commit) committed
# another request's half-done push, and its failed statement rolled that push back while it carried
# on (report D1's third trigger, t_pg_crossthread2.py: an anonymous request with a NUL in its token).
def on_thread(*steps):
    """Run `steps` in order on one new thread, each when its Event is set; returns (thread, done events)."""
    done = [threading.Event() for _ in steps]

    def run():
        for (go, fn), ev in zip(steps, done):
            go.wait(10)
            fn()
            ev.set()
    t = threading.Thread(target=run)
    t.start()
    return t, done


def release(pg):
    getattr(pg, "release", lambda: None)()        # the end of a request


GO = threading.Event()
GO.set()

print("\nA request's commit does not commit another request's push half-way")
pg = fresh()
release(pg)
step2 = threading.Event()
t1, done1 = on_thread((GO, lambda: pg.execute("INSERT INTO records VALUES ('bus-A')")),
                      (step2, lambda: (pg.execute("INSERT INTO records VALUES ('bus-C')"), pg.commit())))
done1[0].wait(10)
t2, done2 = on_thread((GO, lambda: (pg.execute("SELECT 1"), pg.close())))
t2.join(10)
step2.set()
t1.join(10)
push_conn = [c for c in FakeConn.opened if "INSERT INTO records VALUES ('bus-A')" in c.log]
check("the push's two writes were committed together, by the push",
      len(push_conn) == 1 and push_conn[0].log == ["INSERT INTO records VALUES ('bus-A')",
                                                   "INSERT INTO records VALUES ('bus-C')", "COMMIT"])
check("the other request's commit landed on a connection of its own",
      any(c.log == ["SELECT 1", "COMMIT"] for c in FakeConn.opened))

print("\nA request whose statement fails does not roll back another request's push")
pg = fresh()
release(pg)
step2 = threading.Event()
t1, done1 = on_thread((GO, lambda: pg.execute("INSERT INTO records VALUES ('bus-A')")),
                      (step2, lambda: (pg.execute("INSERT INTO records VALUES ('bus-C')"), pg.commit())))
done1[0].wait(10)
FakeConn.fail = once("SELECT id FROM users WHERE id='a\x00b'",
                     lambda: Exception("PostgreSQL text fields cannot contain NUL (0x00) bytes"))
bad = {}
t2, done2 = on_thread((GO, lambda: bad.update(e=raised(lambda: pg.execute("SELECT id FROM users WHERE id='a\x00b'")))))
t2.join(10)
step2.set()
t1.join(10)
push_conn = [c for c in FakeConn.opened if "INSERT INTO records VALUES ('bus-A')" in c.log]
check("the bad request still fails", bad.get("e") is not None)
check("the push was not rolled back under it: bus-A and bus-C committed together",
      len(push_conn) == 1 and "ROLLBACK" not in push_conn[0].log
      and push_conn[0].log[-3:] == ["INSERT INTO records VALUES ('bus-A')", "INSERT INTO records VALUES ('bus-C')",
                                     "COMMIT"])

print("\nA connection is not opened per request: the next request takes the one handed back")
pg = fresh()
release(pg)
for n in range(5):
    t, _ = on_thread((GO, lambda: (pg.execute("SELECT 1"), pg.close(), release(pg))))
    t.join(10)
check("five requests one after another used the one connection", len(FakeConn.opened) == 1)

print("\nWhat a request left open is rolled back before the next request gets the connection")
pg = fresh()
release(pg)
t, _ = on_thread((GO, lambda: (pg.execute("INSERT INTO records VALUES ('left-open')"), release(pg))))
t.join(10)
conn = FakeConn.opened[0]
check("rolled back when it was handed back", conn.log[-1:] == ["ROLLBACK"] and conn.status == _Status.IDLE)
check("and never committed", "COMMIT" not in conn.log)

print("\nA broken connection is not handed to the next request")
pg = fresh()
release(pg)
t, _ = on_thread((GO, lambda: (pg.execute("SELECT 1"), FakeConn.opened[0].drop(), release(pg))))
t.join(10)
t, _ = on_thread((GO, lambda: (pg.execute("SELECT 1"), pg.close(), release(pg))))
t.join(10)
check("the next request opened a working one", len(FakeConn.opened) == 2 and FakeConn.opened[1].log == ["SELECT 1",
                                                                                                         "COMMIT"])

print("\nOnly a few spare connections are kept once a burst is over")
pg = fresh()
release(pg)
keep = getattr(S._PgConn, "KEEP_IDLE", None)
hold, gate = [], threading.Event()
burst = [on_thread((GO, lambda: pg.execute("SELECT 1")), (gate, lambda: (pg.close(), release(pg))))
         for _ in range((keep or 4) + 3)]
for t, done in burst:
    done[0].wait(10)
gate.set()
for t, _ in burst:
    t.join(10)
check("each request of the burst had a connection of its own", len(FakeConn.opened) == (keep or 4) + 3)
check("KEEP_IDLE of them stay open for the next requests, the rest are closed",
      keep is not None and sum(1 for c in FakeConn.opened if not c.closed) == keep)

print("\nA burst bigger than MAX_OPEN opens no more than MAX_OPEN connections, and every request is answered")
pg = fresh()
release(pg)
cap = getattr(pg, "MAX_OPEN", None)
gate = threading.Event()
burst = [on_thread((GO, lambda: pg.execute("SELECT 1")), (gate, lambda: (pg.close(), release(pg))))
         for _ in range(3 * (cap or 4))]
time.sleep(0.3)                    # every request that can have a connection has one by now
had = sum(1 for _, done in burst if done[0].is_set())
gate.set()
for t, _ in burst:
    t.join(10)
print("        %d requests at once: %d had a connection while the first ones held theirs; %d opened in all"
      % (len(burst), had, len(FakeConn.opened)))
check("no more than MAX_OPEN were open at once", cap is not None and had <= cap)
check("the requests past it were answered on connections handed back, not new ones",
      all(done[1].is_set() for _, done in burst) and len(FakeConn.opened) <= (cap or 0))
check("KEEP_IDLE of them stay open once the burst is over",
      sum(1 for c in FakeConn.opened if not c.closed) == S._PgConn.KEEP_IDLE)

print("\nA connection whose thread ended without handing it back does not keep its place under MAX_OPEN")
pg = fresh()
release(pg)
pg.MAX_OPEN, pg.WAIT_SEC = 1, 3
t, _ = on_thread((GO, lambda: pg.execute("SELECT 1")))        # never calls release()
t.join(10)
del FakeConn.opened[:]             # the stand-in keeps every connection it made; a real one goes with its thread
t0 = time.monotonic()
t, done = on_thread((GO, lambda: (pg.execute("SELECT 1"), pg.close(), release(pg))))
t.join(10)
check("the next request is answered at once, not after the wait for a connection (%.2f s)" % (time.monotonic() - t0),
      done[0].is_set() and time.monotonic() - t0 < 1.0)

print("\nA request waiting for a connection is given the next one handed back, or opens one if that one broke")
for broken in (False, True):
    pg = fresh()                   # this thread holds the one connection MAX_OPEN allows
    pg.MAX_OPEN, pg.WAIT_SEC = 1, 5
    got = {}
    t, done = on_thread((GO, lambda: (pg.execute("SELECT 1"), got.update(at=time.monotonic()), pg.close(),
                                      release(pg))))
    time.sleep(0.1)                # it is waiting
    if broken:
        FakeConn.opened[0].drop()
    handed = time.monotonic()
    release(pg)
    t.join(5)
    check("%s: answered %.0f ms after" % ("broken, so closed" if broken else "handed back",
                                          (got.get("at", handed + 99) - handed) * 1000),
          done[0].is_set() and got.get("at", handed + 99) - handed < 0.2 and len(FakeConn.opened) == 1 + broken)

print("\nA connection that would be closed (KEEP_IDLE spares are kept already) goes to a request waiting instead")
pg = fresh()
release(pg)
pg.MAX_OPEN, pg.KEEP_IDLE = 2, 0
gate = threading.Event()
burst = [on_thread((GO, lambda: pg.execute("SELECT 1")), (gate, lambda: (pg.close(), release(pg))))
         for _ in range(6)]
time.sleep(0.3)
gate.set()
for t, _ in burst:
    t.join(10)
check("six requests on two connections, each handed on to a request waiting (%d opened)" % len(FakeConn.opened),
      all(done[1].is_set() for _, done in burst) and len(FakeConn.opened) == 2)
check("and once nobody waits, closed as KEEP_IDLE says", all(c.closed for c in FakeConn.opened))

print("\nIf none is handed back in WAIT_SEC the request is told so, and no connection is opened past MAX_OPEN")
pg = fresh()                       # this thread holds the one connection MAX_OPEN allows, and keeps it
pg.MAX_OPEN, pg.WAIT_SEC = 1, 0.3
pg.execute("SELECT 1")
Busy = getattr(S, "DatabaseBusy", None)
told = []


def _turned_away():
    for _ in range(2):             # the statement that waited, and the next one of the same request
        t0 = time.monotonic()
        told.append((raised(lambda: pg.execute("SELECT 1")), time.monotonic() - t0))
    release(pg)                    # the request is over
    t0 = time.monotonic()
    told.append((raised(lambda: pg.execute("SELECT 1")), time.monotonic() - t0))


t, _ = on_thread((GO, _turned_away))
t.join(5)
check("it is told after WAIT_SEC, with an error of its own kind (%s)" % ["%s %.2f s" % (type(e).__name__, w) for e, w in told],
      Busy is not None and len(told) == 3 and isinstance(told[0][0], Busy) and 0.25 <= told[0][1] < 2.0)
check("its next statement does not wait all over again", len(told) == 3 and isinstance(told[1][0], Busy or int) and told[1][1] < 0.1)
check("the next request on that thread does wait its turn", len(told) == 3 and told[2][1] >= 0.25)
check("and no second connection was opened (%d)" % len(FakeConn.opened), len(FakeConn.opened) == 1)
release(pg)
t, done = on_thread((GO, lambda: (pg.execute("SELECT 1"), pg.close(), release(pg))))
t.join(5)
check("once one is handed back, requests are answered again, on it", done[0].is_set() and len(FakeConn.opened) == 1)

print("\nA request holds a connection for a transaction, not from its first statement to its last")
pg = fresh()
release(pg)
pg.MAX_OPEN, pg.WAIT_SEC = 1, 3
photo = threading.Event()          # a photo a phone is still sending: the login is checked, the body is not all here
t1, done1 = on_thread((GO, lambda: (pg.execute("SELECT 1"), pg.close())),
                      (photo, lambda: (pg.execute("SELECT 2"), pg.close(), release(pg))))
done1[0].wait(5)
t0 = time.monotonic()
t2, done2 = on_thread((GO, lambda: (pg.execute("SELECT 3"), pg.close(), release(pg))))
t2.join(5)
check("somebody else's poll is answered while the photo is still coming in (%.2f s)" % (time.monotonic() - t0),
      done2[0].is_set() and time.monotonic() - t0 < 0.5)
photo.set()
t1.join(5)
check("and the photo's request goes on when it is here, on the same one connection",
      done1[1].is_set() and len(FakeConn.opened) == 1 and FakeConn.opened[0].log.count("COMMIT") == 3)

print("\nRequests queued for _lock hold no connection, however long the one inside it takes")
pg = fresh()
release(pg)
pg.MAX_OPEN, pg.WAIT_SEC = 2, 3
was_pg, S._PG_CONN = S._PG_CONN, pg
try:
    inside, let_go, asked, answered = threading.Event(), threading.Event(), [], []

    def _stands_still():
        with S._lock:
            pg.execute("SELECT pg_advisory_xact_lock(1)")      # waiting for another container's write
            inside.set()
            let_go.wait(10)
            pg.close()
        release(pg)

    def _queued(n):
        pg.execute("SELECT 1")                                 # who is asking
        pg.commit()                                            # committed, not closed: the lock takes it back all the same
        asked.append(n)
        with S._lock:
            pg.execute("UPDATE records SET data='%d'" % n)
            pg.close()
        answered.append(n)
        release(pg)
    slow = threading.Thread(target=_stands_still)
    slow.start()
    inside.wait(5)
    queue = [threading.Thread(target=_queued, args=(n,)) for n in range(20)]
    for t in queue:
        t.start()
    until = time.monotonic() + 5
    while len(asked) < 20 and time.monotonic() < until:
        time.sleep(0.01)
    time.sleep(0.1)
    check("twenty have asked and are waiting (%d), with %d connections open in all" % (len(asked), len(FakeConn.opened)),
          len(asked) == 20 and not answered and len(FakeConn.opened) <= 3)
    t0 = time.monotonic()
    t, done = on_thread((GO, lambda: (pg.execute("SELECT 1"), pg.close(), release(pg))))
    t.join(5)
    check("a request that does not need _lock is answered meanwhile (%.2f s)" % (time.monotonic() - t0),
          done[0].is_set() and time.monotonic() - t0 < 0.5)
    let_go.set()
    for t in [slow] + queue:
        t.join(10)
    check("and all twenty once it lets go, with no more connections (%d)" % len(FakeConn.opened),
          len(answered) == 20 and len(FakeConn.opened) <= 3)
finally:
    let_go.set()
    S._PG_CONN = was_pg

print("\nUnder _lock the connection is kept over close(), and handed back when the lock is left")
pg = fresh()
release(pg)
was_pg, S._PG_CONN = S._PG_CONN, pg
try:
    kept = []

    def _writes():
        with S._lock:
            pg.execute("INSERT INTO records VALUES ('a')")
            pg.close()
            kept.append(getattr(pg._mine, "c", None) is not None)
            pg.execute("INSERT INTO records VALUES ('b')")
            pg.close()
        kept.append(getattr(pg._mine, "c", None) is None)
    for _ in range(5):
        t, _done = on_thread((GO, _writes))
        t.join(5)
    check("five writers one after another, two transactions each, on one connection (%d opened)" % len(FakeConn.opened),
          kept == [True, True] * 5 and len(FakeConn.opened) == 1)

    left, later = threading.Event(), threading.Event()

    def _leaves_it_open():
        with S._lock:
            pg.execute("INSERT INTO records VALUES ('mine')")
        left.set()
        later.wait(5)
        pg.close()
        release(pg)
    t, _done = on_thread((GO, _leaves_it_open))
    left.wait(5)
    t2, _done = on_thread((GO, _writes))
    t2.join(5)
    mine = [c for c in FakeConn.opened if "INSERT INTO records VALUES ('mine')" in c.log]
    check("a transaction still open when the lock is left stays with its request, and the next writer has another",
          len(mine) == 1 and mine[0].log[-1] == "INSERT INTO records VALUES ('mine')" and not t2.is_alive())
    later.set()
    t.join(5)
    check("until that request ends it", mine[0].log[-1] == "COMMIT")
finally:
    S._PG_CONN = was_pg

print("\nA WhatsApp delivery, handled off the request thread, hands its connection back when it is done")
pg = fresh()
release(pg)
was = S._PG_CONN, S._USE_PG, S._SCHEMA_OK
real_entries = S.wa_client.extract_entries
S._PG_CONN, S._USE_PG, S._SCHEMA_OK = pg, True, True
try:
    S.wa_client.extract_entries = lambda body: (S.db().execute("SELECT 1"), [])[1]
    t = threading.Thread(target=S._wa_handle, args=({},))
    t.start()
    t.join(10)
    t, _ = on_thread((GO, lambda: (pg.execute("SELECT 1"), pg.close(), release(pg))))
    t.join(10)
    check("the next request takes the connection the delivery used, rather than opening one",
          len(FakeConn.opened) == 1)
finally:
    S.wa_client.extract_entries = real_entries
    S._PG_CONN, S._USE_PG, S._SCHEMA_OK = was

print("\nA request holding _lock never waits for a connection that requests waiting for _lock hold")
pg = fresh()
release(pg)
pg.MAX_OPEN, pg.WAIT_SEC = 2, 3
was_pg, S._PG_CONN = S._PG_CONN, pg
try:
    go_on, took = threading.Event(), {}

    def _behind(ready):            # a statement first, then the lock
        pg.execute("SELECT 1")
        ready.set()
        go_on.wait(10)
        with S._lock:
            pg.execute("UPDATE records SET data='qty 4' WHERE id='p-brake'")
            pg.commit()
        release(pg)

    def _writer():                 # the lock first, before any statement
        t0 = time.monotonic()
        with S._lock:
            pg.execute("UPDATE records SET data='qty 3' WHERE id='p-brake'")
            pg.commit()
        took["s"] = time.monotonic() - t0
        release(pg)
    readies = [threading.Event() for _ in range(2)]
    behind = [threading.Thread(target=_behind, args=(r,)) for r in readies]
    for t in behind:
        t.start()
    for r in readies:
        r.wait(10)                 # the two connections MAX_OPEN allows are held, by requests about to want _lock
    tw = threading.Thread(target=_writer)
    tw.start()
    time.sleep(0.3)
    go_on.set()
    for t in [tw] + behind:
        t.join(10)
    check("the request that asked for _lock with no connection was answered at once (%.2f s)"
          % took.get("s", 99), took.get("s", 99) < 0.25)
    check("the requests it found holding the connections were answered too", not any(t.is_alive() for t in [tw] + behind))
    check("on one connection besides the MAX_OPEN they hold, which is the one kept for whoever has _lock (%d)"
          % len(FakeConn.opened), len(FakeConn.opened) <= 3)
finally:
    S._PG_CONN = was_pg


# --------------------------------------------------------------------------------------------------
# A write that raises (report S3: a storekeeper's push with a malformed record after a stock change).
# The exception leaves the transaction open on this thread's connection. Nothing may commit it later,
# and it must not sit holding its row locks while the next writer goes in under _lock.
print("\nA write that raises inside `with _lock:` is rolled back before the next writer gets the lock")
pg = fresh()
was_pg, S._PG_CONN = S._PG_CONN, pg
try:
    conn = FakeConn.opened[0]
    seen = {}

    def _rollback_seeing_lock(real=conn.rollback):
        seen["lock held"] = S._lock.locked()
        real()
    conn.rollback = _rollback_seeing_lock

    def _write_then_raise():
        with S._lock:
            pg.execute("UPDATE records SET data='qty 3' WHERE id='p-brake'")
            int("not-a-number")
    err = raised(_write_then_raise)
    check("the error still reaches the caller", isinstance(err, ValueError))
    check("the half-done write was rolled back, not left open", conn.log[-1:] == ["ROLLBACK"]
          and conn.status == _Status.IDLE and "COMMIT" not in conn.log)
    check("rolled back while the lock was still held", seen.get("lock held") is True)
    check("and the lock is free again", not S._lock.locked())
    with S._lock:
        pg.execute("UPDATE records SET data='qty 4' WHERE id='p-brake'")
    check("leaving the block normally rolls nothing back: committing stays the caller's job",
          conn.status == _Status.INTRANS and conn.log[-1].endswith("'p-brake'"))
    pg.commit()

    print("\nA request that raises is rolled back first, and then answered 500")

    class _Handler:
        command, path = "POST", "/push?since=1"

        def __init__(self):
            self.sent = []

        def _send(self, code, payload=None, **kw):
            self.sent.append((code, payload, list(conn.log)))

    def _push_that_raises(self):
        pg.execute("UPDATE records SET data='qty 3' WHERE id='p-brake'")
        int("not-a-number")
    h = _Handler()
    err = raised(lambda: S._one_request(_push_that_raises)(h))
    check("the handler's error does not escape the request", err is None)
    check('the caller is answered 500 with {"ok": false, "error": ...}', len(h.sent) == 1 and h.sent[0][0] == 500
          and (h.sent[0][1] or {}).get("ok") is False and bool((h.sent[0][1] or {}).get("error")))
    check("after the push's transaction was rolled back", bool(h.sent) and h.sent[0][2][-1:] == ["ROLLBACK"]
          and "COMMIT" not in h.sent[0][2][-2:])

    print("\nA request that finds no connection free is answered 503, and told when to ask again")

    def _no_connection(self):
        raise Busy("no database connection was free") if Busy else RuntimeError("DatabaseBusy is not there")
    h = _Handler()
    h._send = lambda code, payload=None, **kw: h.sent.append((code, payload, kw))
    err = raised(lambda: S._one_request(_no_connection)(h))
    check('503, {"ok": false} and Retry-After', err is None and len(h.sent) == 1 and h.sent[0][0] == 503
          and (h.sent[0][1] or {}).get("ok") is False and 1 <= (h.sent[0][2].get("retry_after") or 0) <= 30)
finally:
    S._PG_CONN = was_pg

print("\nOn SQLite (no Postgres connection) an exception just leaves the lock free")


def _raise_in_lock():
    with S._lock:
        raise KeyError("x")


check("the error reaches the caller and the lock is free", isinstance(raised(_raise_in_lock), KeyError)
      and not S._lock.locked())

print("\nRESULT: " + ("ALL PASS" if not FAILS else "%d FAILED -> %s" % (len(FAILS), FAILS)))
sys.exit(1 if FAILS else 0)
