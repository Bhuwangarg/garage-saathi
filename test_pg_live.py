#!/usr/bin/env python3
"""The Postgres failures of the 17 Dec server-bugs report, run against a real Postgres.

Every other suite here runs on a SQLite file, and production runs on Postgres. The failures below only
exist on Postgres, so this starts the real server (sync_server.Handler, threaded, as `python sync_server.py`
runs it) on scratch databases and makes each one happen. Two test-only hooks in the write guard set the
scene: a record whose id starts with `slow-` makes it sleep, so a push is reliably still inside its
transaction when the next thing happens, and one whose id starts with `raise-` makes it raise, so a push
fails part-way. A third, GS_TEST_ALSO_WRITE, lets a role write a store it may not, for the one D2 check that
needs a writer sent a redacted copy, which no role is today. They live in the launcher below and nowhere in
the server.

What must hold, and the finding each section is about:

  D1  A push whose transaction is cut short -- the connection dropped, or Postgres picked it as a deadlock
      victim -- either answers with a failure, so the phone keeps its outbox and sends again, or stored
      every record it was given. It used to answer `applied: N` and keep only the tail of the batch.
      And one request's failure is its own: on a threaded server every request shared the one
      connection, so another request's failing statement -- one with no login at all -- rolled back a
      push that went on to answer `applied: N`.
  S3  A push that raises part-way (after a stock change) is answered, and leaves nothing open for a
      later request to commit. A storekeeper's stock count used to change that way with no stock-move
      row, and the push itself got no answer at all. A malformed record was what made it raise; that
      is refused on its own now (C3), so the `raise-` hook does it.
  D4  Two containers writing at once never give two rows one rev, and a device pulling in between
      receives both rows. It used to move its cursor past the shared rev and never get the second.
  C1  A row jsonb refuses (half an emoji, a NUL or a NaN, stored before push() cleaned them) no
      longer fails the pulls that filter on a field of its store: a mechanic's, a driver's. It did,
      on every poll, and a failed pull never moves the cursor. And a record pushed with half an emoji
      or a NUL is stored as text jsonb accepts.
  P1  A driver's stop arrival is checked for a duplicate against the arrivals stamped in a window
      before its day, not every arrival ever logged. The window's SQL runs here as on SQLite, and the
      arrivals it must still find (one logged just after midnight in India, one for a day long past,
      one stored with no stamp) are found. test_triplog_guard.py has the rest on SQLite.
  W3  A mechanic taken off a job card is sent the change that took them off: the query that narrows a
      mechanic's pull matches the card's former crew (`prevAssignees`) as well as its crew, written in
      jsonb here and in json_each on SQLite. It was never sent. test_unassign.py has the rest on SQLite.
  D2  An edit sent with `base` and `touched` keeps the stored value of every field it did not name and is
      never refused as stale: a mechanic's offline note no longer opens a card the supervisor closed, and a
      storekeeper's part issue no longer gives a card back to the mechanic it was taken from (R2-2, the
      contract's third revision). The guards judge the record as it will be stored: a close and a sign-off
      stay (R2-4), a gate release is judged on the stored items (F3), a departure stands (R2-1). A go or a hold
      made on the copy of a check sent to the office again since is refused, saying so (22 Dec). A field the
      sender's role is never sent cannot be removed by naming it. Without the pair, as a delete, or onto a
      deleted record, as before, W1 included. test_push_base.py has the rest on SQLite.
  W2  The owner or a supervisor, on the latest copy, can put labour hours down; they could not, nor can
      anyone else, nor anyone on an old copy. A bus's own readings the owner alone (22 Dec), and on an
      old copy too, by the number that was wrong.
  Sent again  A push whose answer was lost, sent again as it was, is answered applied and changes nothing: each
      step of a gate check, a card closed and signed off, a check-in timed by the server, the night list, a name
      on redBus, an edit on an old copy; and a gate check's sending after the office decided on it leaves the
      decision. test_sent_again.py has every store and role on SQLite.
  S5  A burst of wrong PINs for one login, sent at once to several containers, has no more than
      MAX_FAILS of them checked. Each container counted on its own, and 6 to 9 were.
  Asked twice  A new login asked for again after a lost answer, at two containers at once, is one login and both are
      told so (22 Dec). The look for it and the making of it are one step under the lock D4 hands revs out under:
      without it both looked, both found nothing and the second was answered 500. test_login_repeat.py has the rest
      on SQLite.
  The change log (22 Dec). Its lines are written in the transaction of the changes they are about, and what cannot be
      written leaves those standing: on Postgres a statement that fails ends the whole transaction. test_changelog.py has
      the rest on SQLite.
  Own PIN  One person's PIN changed at two containers at once: one is done, and the PIN is that one's.
  One supplier  The same new supplier sent to two containers at once is one supplier.
  R2-3 A sign-in is answered without waiting out another container's write (review of 18 Dec). The time
      it puts on the roster record needs the lock D4 hands revs out under, and a sign-in waited for a
      1,000-row push to commit, alone or behind a push of its own container waiting for it; it now waits
      LOGIN_STAMP_WAIT_MS at most, keeps the time in the users table, and leaves the roster to the next
      sign-in. A push still waits for the lock.
  R2-6 A burst of polls on one threaded server holds no more Postgres connections than PG_MAX_CONNS, and one
      besides for the request that is writing (review of 18 Dec). Every request that overlapped another
      opened one of its own, and nothing bounded how many: 24 polls at once opened 13 new sessions, each
      one of the client slots Supabase limits.
  SRV-2 Nor when another container's write stands still for longer than anybody waits (review of 22 Dec):
      each request behind it held a connection, and one more was opened for each that had waited 5 s: 97
      of the database's 100, and answers of 500. And a photo still coming in holds none.
  A container that stops in the middle of a write holds everybody's writes up for a minute, not for good.

It needs a Postgres it may create and drop databases on, and psycopg for the Python that runs it:

    GS_TEST_PG=postgresql://postgres@127.0.0.1:55432/postgres  <python with psycopg>  test_pg_live.py

Without them it does not run, and says so: CI has no Postgres, and test_pgconn.py covers the same
decisions there with a stand-in. It refuses any host but this machine, because it drops databases.
"""
import collections
import json
import os
import socket
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ADMIN = os.environ.get("GS_TEST_PG", "").strip()
FAILS = []


def check(label, cond, detail=""):
    print("  %s  %s" % ("ok " if cond else "FAIL", label))
    if not cond:
        if detail:
            print("        " + detail)
        FAILS.append(label)


def not_run(why):
    print("=" * 78)
    print("test_pg_live.py DID NOT RUN: %s" % why)
    print("Nothing on Postgres was checked. test_pgconn.py covers the same decisions without a database.")
    print("=" * 78)
    sys.exit(0)


if not ADMIN:
    not_run("GS_TEST_PG is not set (a scratch Postgres this test may create and drop databases on)")
try:
    import psycopg
except ImportError:
    not_run("psycopg is not installed for %s" % sys.executable)
if urllib.parse.urlparse(ADMIN).hostname not in ("127.0.0.1", "localhost", "::1"):
    not_run("GS_TEST_PG points at %r; this test drops databases, so it only runs on this machine"
            % urllib.parse.urlparse(ADMIN).hostname)
try:
    psycopg.connect(ADMIN, autocommit=True, connect_timeout=5).close()
except Exception as e:
    not_run("no Postgres answered at GS_TEST_PG (%s)" % type(e).__name__)

sys.path.insert(0, HERE)
os.environ.pop("DATABASE_URL", None)
os.environ["DB_PATH"] = tempfile.mktemp(suffix=".db")      # this process only reads SEED_USERS below
import sync_server as S  # noqa: E402

# The demo logins' PINs, taken from the server's own seed list (live only with ENABLE_DEMO_SEED=1, which the
# servers below set) rather than written into this file.
PINS = {uid: pin for uid, _name, _role, pin in S.SEED_USERS}
DBS = []


def scratch_db(tag):
    name = "gs_test_%s_%d" % (tag, os.getpid())
    with psycopg.connect(ADMIN, autocommit=True) as c:
        c.execute('DROP DATABASE IF EXISTS "%s" WITH (FORCE)' % name)
        c.execute('CREATE DATABASE "%s"' % name)
    DBS.append(name)
    u = urllib.parse.urlparse(ADMIN)
    return name, urllib.parse.urlunparse(u._replace(path="/" + name))


def drop_dbs():
    with psycopg.connect(ADMIN, autocommit=True) as c:
        for name in DBS:
            c.execute('DROP DATABASE IF EXISTS "%s" WITH (FORCE)' % name)


LAUNCH = r"""
import os, sys, time
sys.path.insert(0, os.environ["GS_TEST_REPO"])
sys.dont_write_bytecode = True
import sync_server as S
from http.server import ThreadingHTTPServer
slow = float(os.environ.get("GS_TEST_SLOW_GUARD") or 0)
# A PIN's hash that takes a moment: whatever is done around one is then not over before another container comes.
if os.environ.get("GS_TEST_SLOW_PIN"):
    _hash = S.hash_pin
    S.hash_pin = lambda salt, pin: (time.sleep(float(os.environ["GS_TEST_SLOW_PIN"])), _hash(salt, pin))[1]
_guard = S._guard_write
def _test_guard(store, rid, data, actor, existing, c=None):
    if slow and str(rid).startswith("slow-"):
        time.sleep(slow)
    if str(rid).startswith("raise-"):
        raise RuntimeError("test hook: the write guard failed")
    return _guard(store, rid, data, actor, existing, c)
S._guard_write = _test_guard
# "store:role,...": a role let write a store it may not, for one check (the D2 redaction case).
for _pair in filter(None, (os.environ.get("GS_TEST_ALSO_WRITE") or "").split(",")):
    _st, _role = _pair.split(":")
    S.WRITE_ROLES[_st] = set(S.WRITE_ROLES[_st]) | {_role}
S.db().close()
S.bootstrap()
srv = ThreadingHTTPServer(("127.0.0.1", 0), S.Handler)
with open(os.environ["GS_TEST_PORT_FILE"] + ".tmp", "w") as f:
    f.write(str(srv.server_address[1]))
os.replace(os.environ["GS_TEST_PORT_FILE"] + ".tmp", os.environ["GS_TEST_PORT_FILE"])
srv.serve_forever()
"""


class Server:
    """The real Handler in its own process, on a port the kernel picks, against one scratch database."""

    def __init__(self, url, slow=0.0, extra=None):
        env = {k: v for k, v in os.environ.items()
               if k not in ("TURSO_URL", "TURSO_DATABASE_URL", "TURSO_AUTH_TOKEN", "VERCEL", "DB_PATH")}
        env.update(DATABASE_URL=url, ENABLE_DEMO_SEED="1", PYTHONDONTWRITEBYTECODE="1", GS_TEST_REPO=HERE,
                   UPLOADS_DIR=tempfile.mkdtemp(prefix="gs-pg-live-up-"), GS_TEST_SLOW_GUARD=str(slow))
        env.update(extra or {})
        self.log = tempfile.NamedTemporaryFile("w+", prefix="gs-pg-live-", suffix=".log", delete=False)
        port_file = self.log.name + ".port"
        env["GS_TEST_PORT_FILE"] = port_file
        self.p = subprocess.Popen([sys.executable, "-c", LAUNCH], env=env, cwd=tempfile.gettempdir(),
                                  stdout=self.log, stderr=subprocess.STDOUT)
        for _ in range(300):
            if os.path.exists(port_file) or self.p.poll() is not None:
                break
            time.sleep(0.05)
        if not os.path.exists(port_file):
            self.stop()
            raise RuntimeError("server did not start; its log is %s" % self.log.name)
        with open(port_file) as f:
            self.base = "http://127.0.0.1:%d" % int(f.read())

    def stop(self):
        self.p.terminate()
        try:
            self.p.wait(10)
        except subprocess.TimeoutExpired:
            self.p.kill()

    def req(self, method, path, body=None, token=None, timeout=60):
        h = {"Content-Type": "application/json"}
        if token:
            h["Authorization"] = "Bearer " + token
        data = json.dumps(body).encode() if body is not None else None
        r = urllib.request.Request(self.base + path, data=data, method=method, headers=h)
        try:
            with urllib.request.urlopen(r, timeout=timeout) as resp:
                raw = resp.read()
                status = resp.status
        except urllib.error.HTTPError as e:
            raw, status = e.read(), e.code
        except Exception as e:                 # no HTTP answer at all: the socket closed or reset
            return None, repr(e)
        try:
            return status, json.loads(raw)
        except ValueError:
            return status, raw

    def login(self, uid):
        st, b = self.req("POST", "/auth/login", {"userId": uid, "pin": PINS[uid]})
        if st != 200:
            raise RuntimeError("login %s answered %s %s" % (uid, st, b))
        return b["token"]

    def push(self, token, recs):
        return self.req("POST", "/push", {"deviceId": "dev-pg-live", "records": recs}, token=token)

    def drain(self, token, since=0):
        """Pull page after page from `since`, as a device does: (records by store|id, the cursor it ends on)."""
        got = {}
        for _ in range(200):
            st, b = self.req("GET", "/pull?since=%d" % since, token=token)
            if st != 200:
                raise RuntimeError("pull answered %s %s" % (st, str(b)[:200]))
            for r in b["records"]:
                got[r["store"] + "|" + r["id"]] = r
            since = b["maxRev"]
            if not b["more"]:
                return got, since
        raise RuntimeError("pull never reached the end")


def rec(store, rid, data, upd):
    return {"store": store, "id": rid, "data": dict(data, id=rid), "updatedAt": upd}


def stored(url, store, ids):
    with psycopg.connect(url) as c:
        return {r[0] for r in c.execute("SELECT id FROM records WHERE store=%s AND id = ANY(%s)",
                                        (store, list(ids))).fetchall()}


def landed_or_failed(label, url, answer, store, ids):
    """D1's rule for one push: a 200 means every record is stored; anything else means the phone sends again."""
    st, body = answer
    have = stored(url, store, ids)
    if st == 200:
        check("%s: answered 200, and every record of it is stored" % label, have == set(ids),
              "answered %s; stored %s; missing %s" % (str(body)[:120], sorted(have), sorted(set(ids) - have)))
        return True
    check("%s: answered a failure (%s), so the phone keeps the batch" % (label, st if st else "no answer"), True)
    return False


try:
    print("D1. A connection dropped part-way through a push")
    name, url = scratch_db("drop")
    srv = Server(url, slow=2.0)
    try:
        owner = srv.login("u-owner")
        t0 = int(time.time() * 1000)
        batch = [rec("buses", "bus-A", {"regNo": "RJ14 A 1"}, t0), rec("buses", "slow-B", {"regNo": "RJ14 B 2"}, t0),
                 rec("buses", "bus-C", {"regNo": "RJ14 C 3"}, t0)]
        out = {}
        th = threading.Thread(target=lambda: out.update(r=srv.push(owner, batch)))
        th.start()
        time.sleep(0.8)                        # bus-A is written; the push is asleep in slow-B's guard
        with psycopg.connect(ADMIN, autocommit=True) as c:
            n = c.execute("SELECT count(pg_terminate_backend(pid)) FROM pg_stat_activity WHERE datname=%s",
                          (name,)).fetchone()[0]
        th.join()
        check("the server's connection was cut while the push was inside its transaction", n >= 1)
        if not landed_or_failed("the cut push", url, out["r"], "buses", ["bus-A", "slow-B", "bus-C"]):
            again = srv.push(owner, batch)
            check("sent again, as the phone does, it lands whole",
                  again[0] == 200 and stored(url, "buses", ["bus-A", "slow-B", "bus-C"]) == {"bus-A", "slow-B", "bus-C"},
                  "answered %s" % (again,))
    finally:
        srv.stop()

    print("\nD1. Two containers write the same two buses in opposite orders (a deadlock, until revs were "
          "taken under one lock)")
    name, url = scratch_db("deadlock")
    a, b = Server(url, slow=2.0), Server(url, slow=2.0)
    try:
        own_a, sup_b = a.login("u-owner"), b.login("u-sup")
        t0 = int(time.time() * 1000)
        batch_a = [rec("buses", "bus-P", {"regNo": "P from A"}, t0), rec("buses", "slow-A", {"regNo": "SA"}, t0),
                   rec("buses", "bus-Q", {"regNo": "Q from A"}, t0)]
        batch_b = [rec("buses", "bus-Q", {"regNo": "Q from B"}, t0), rec("buses", "slow-B", {"regNo": "SB"}, t0),
                   rec("buses", "bus-P", {"regNo": "P from B"}, t0)]
        out = {}
        ta = threading.Thread(target=lambda: out.update(a=a.push(own_a, batch_a)))
        tb = threading.Thread(target=lambda: out.update(b=b.push(sup_b, batch_b)))
        ta.start()
        time.sleep(0.3)
        tb.start()
        ta.join()
        tb.join()
        ok_a = landed_or_failed("container A's push", url, out["a"], "buses", ["bus-P", "slow-A", "bus-Q"])
        ok_b = landed_or_failed("container B's push", url, out["b"], "buses", ["bus-Q", "slow-B", "bus-P"])
        for ok, srv, tok, batch in ((ok_a, a, own_a, batch_a), (ok_b, b, sup_b, batch_b)):
            if not ok:
                srv.push(tok, batch)               # as the phone does: the same batch, unchanged
        everything = {"bus-P", "bus-Q", "slow-A", "slow-B"}
        check("after any failed push is sent again, all four records are stored",
              stored(url, "buses", everything) == everything)
    finally:
        a.stop()
        b.stop()

    print("\nOne process: another request's failing statement arrives while a push is in its transaction")
    name, url = scratch_db("thread")
    srv = Server(url, slow=2.0)
    try:
        owner = srv.login("u-owner")
        t0 = int(time.time() * 1000)
        batch = [rec("buses", "bus-A", {"regNo": "RJ14 A 1"}, t0), rec("buses", "slow-B", {"regNo": "RJ14 B 2"}, t0),
                 rec("buses", "bus-C", {"regNo": "RJ14 C 3"}, t0)]
        out = {}
        th = threading.Thread(target=lambda: out.update(r=srv.push(owner, batch)))
        th.start()
        time.sleep(0.8)
        # No login needed: a bearer token with a NUL in it makes the token lookup's SELECT fail on Postgres.
        # Sent over a raw socket because an HTTP client may refuse to put a NUL in a header at all.
        k = socket.create_connection(("127.0.0.1", int(srv.base.rsplit(":", 1)[1])), timeout=20)
        k.sendall(b"GET /pull?since=0 HTTP/1.1\r\nHost: x\r\nAuthorization: Bearer a\x00b.9999999999.x\r\n"
                  b"Connection: close\r\n\r\n")
        try:
            while k.recv(65536):
                pass
        except OSError:
            pass
        k.close()
        th.join()
        landed_or_failed("the push", url, out["r"], "buses", ["bus-A", "slow-B", "bus-C"])
    finally:
        srv.stop()

    print("\nS3. A storekeeper's push raises part-way: a stock change, then a record whose guard raises")
    name, url = scratch_db("partial")
    srv = Server(url)
    try:
        owner, store = srv.login("u-owner"), srv.login("u-store")
        t0 = int(time.time() * 1000)
        st, body = srv.push(owner, [rec("parts", "p-brake", {"name": "Brake pad", "qty": 10}, t0)])
        check("the owner's count of 10 is stored", st == 200, "answered %s %s" % (st, body))
        st, body = srv.push(store, [rec("parts", "p-brake", {"name": "Brake pad", "qty": 3}, t0 + 5),
                                    rec("parts", "raise-zz", {"name": "Brake shoe", "qty": 1}, t0 + 5)])
        check("the push is answered (%s), not dropped" % (st if st else "nothing"), st is not None, str(body)[:120])
        check("  ...with a 500: it did raise part-way, so the check below is about something", st == 500,
              str(body)[:120])
        if st is not None and st >= 500:
            check('  ...and the 500 is JSON the client can read, {"ok": false, ...}',
                  isinstance(body, dict) and body.get("ok") is False and bool(body.get("error")), str(body)[:120])
        srv.req("GET", "/pull?since=0", token=owner)          # later requests, from anybody: one used to commit it
        srv.req("GET", "/pull?since=0", token=store)
        with psycopg.connect(url) as c:
            row = c.execute("SELECT data FROM records WHERE store='parts' AND id='p-brake'").fetchone()
            moves = c.execute("SELECT COUNT(*) FROM records WHERE store='stockmoves'").fetchone()[0]
        qty = json.loads(row[0]).get("qty") if row else None
        check("the count changed only together with a stock-move row (qty %s, %d stock moves)" % (qty, moves),
              (qty == 10 and moves == 0) or (qty == 3 and moves >= 1))
    finally:
        srv.stop()

    print("\nD4. Two containers write at once while a device pulls through one of them")
    name, url = scratch_db("rev")
    a, b = Server(url, slow=2.0), Server(url)
    try:
        owner = a.login("u-owner")
        device = b.login("u-sup")
        _, cur = b.drain(device)
        t0 = int(time.time() * 1000)
        out = {}
        th = threading.Thread(target=lambda: out.update(r=a.push(owner, [rec("buses", "slow-X", {"regNo": "RJ14 X 1"}, t0)])))
        th.start()
        time.sleep(0.7)                        # container A has its rev and is asleep in slow-X's guard
        fast = b.push(owner, [rec("buses", "fast-Y", {"regNo": "RJ14 Y 2"}, t0)])
        got, cur = b.drain(device, cur)        # the device pulls through container B meanwhile
        th.join()
        later, cur = b.drain(device, cur)
        check("both pushes landed", fast[0] == 200 and out["r"][0] == 200, "B %s, A %s" % (fast, out["r"]))
        check("the device received slow-X", "buses|slow-X" in got or "buses|slow-X" in later,
              "it received %s, then %s" % (sorted(got), sorted(later)))
        with psycopg.connect(url) as c:
            shared = c.execute("SELECT rev, COUNT(*) FROM records GROUP BY rev HAVING COUNT(*) > 1").fetchall()
        check("no two rows share a rev", not shared, "shared revs (rev, rows): %s" % shared)
    finally:
        a.stop()
        b.stop()

    print("\nC3. Input Postgres cannot store is told so, and refused on its own inside a batch")
    name, url = scratch_db("shape")
    srv = Server(url)
    try:
        owner = srv.login("u-owner")
        st, body = srv.req("POST", "/auth/login", {"userId": "a\u0000", "pin": S.random_pin()})
        check("a login id with a NUL is answered 400 (it got no answer, then a 500)", st == 400, "%s %s" % (st, body))
        t0 = int(time.time() * 1000)
        st, body = srv.push(owner, [rec("buses", "bus-ok", {"regNo": "RJ14 OK 1"}, t0),
                                    {"store": "bus\u0000es", "id": "bus-nul", "data": {"id": "bus-nul"},
                                     "updatedAt": t0}])
        refused = [r for r in (body.get("refused") or [] if isinstance(body, dict) else [])
                   if r.get("id") == "bus-nul"]
        check("a batch with a NUL in one record's store answers 200 and refuses that record by name",
              st == 200 and len(refused) == 1, "%s %s" % (st, body))
        check("  ...and the rest of the batch is stored", stored(url, "buses", ["bus-ok"]) == {"bus-ok"})
        st, body = srv.req("GET", "/pull?since=%d" % 2 ** 70, token=owner)
        check("a cursor past what the rev column holds is answered 400 here too", st == 400, "%s %s" % (st, body))
        # A session token's login id went to Postgres as sent, and Postgres refuses a NUL in text (review of
        # 18 Dec, F6). SQLite does not mind, so this is the one place it shows.
        for method, path in (("GET", "/pull?since=0"), ("POST", "/push"), ("GET", "/v2/data/pull?since=0")):
            st, body = srv.req(method, path, {"records": []} if method == "POST" else None,
                               token=owner.split(".")[0] + "\u0000." + owner.split(".", 1)[1])
            check("%s %s with a NUL in the token's login id is answered 401, not 500" % (method, path.split("?")[0]),
                  st == 401, "%s %s" % (st, str(body)[:160]))
    finally:
        srv.stop()

    print("\nC1. Rows jsonb refuses -- half an emoji, a NUL, a NaN -- already stored, and one pushed now")
    name, url = scratch_db("text")
    srv = Server(url)
    try:
        sup, m1, m2, d1 = srv.login("u-sup"), srv.login("u-m1"), srv.login("u-m2"), srv.login("u-d1")
        _, at_m1 = srv.drain(m1)
        _, at_m2 = srv.drain(m2)
        _, at_d1 = srv.drain(d1)
        t0 = int(time.time() * 1000)
        # As push() stored them before it cleaned text: json.dumps writes half an emoji and a NUL as \u
        # escapes and a NaN as a bare word, and Postgres jsonb refuses each of the three.
        bad = (("jobcards", "jc-half", {"status": "open", "assignees": [{"userId": "u-m3"}], "remark": "pads\ud83d"}),
               ("jobcards", "jc-nul", {"status": "open", "assignees": [{"userId": "u-m3"}], "remark": "a\x00b"}),
               ("attendance", "att-nan", {"userId": "u-d1", "at": t0, "lat": float("nan")}))
        with psycopg.connect(url) as c:
            top = c.execute("SELECT COALESCE(MAX(rev),0) FROM records").fetchone()[0]
            for n, (store, rid, data) in enumerate(bad):
                c.execute("INSERT INTO records(store,id,data,updatedAt,rev) VALUES(%s,%s,%s,%s,%s)",
                          (store, rid, json.dumps(dict(data, id=rid)), t0, top + 1 + n))
        refused = []
        for store, rid, _ in bad:
            try:
                with psycopg.connect(url) as c:
                    c.execute("SELECT data::jsonb FROM records WHERE store=%s AND id=%s", (store, rid)).fetchone()
            except psycopg.Error:
                refused.append(rid)
        check("Postgres refuses all three rows as jsonb, which is what this section is about (%s)" % refused,
              len(refused) == len(bad))
        for who, tok, cur in (("mechanic u-m1, on neither card", m1, at_m1), ("driver u-d1", d1, at_d1)):
            st, body = srv.req("GET", "/pull?since=%d" % cur, token=tok)
            check("%s: the next poll answers (%s)" % (who, st if st else "nothing"), st == 200, str(body)[:160])
            try:
                got, end = srv.drain(tok, cur)
            except RuntimeError as e:
                got, end = {}, cur
                print("        " + str(e)[:160])
            check("  ...and the cursor gets past the three rows (%s, rows at %s..%s)" % (end, top + 1, top + 3),
                  end >= top + 3)
            if who.startswith("driver"):
                own = (got.get("attendance|att-nan") or {}).get("data") or {}
                check("  ...bringing their own check-in, its NaN sent as null", "attendance|att-nan" in got
                      and "lat" in own and own["lat"] is None, str(own)[:160])
            else:
                check("  ...and no card they are not on", not any(k.startswith("jobcards|") for k in got),
                      str(sorted(got))[:160])
        st, body = srv.push(sup, [rec("jobcards", "jc-new", {"status": "open", "assignees": [{"userId": "u-m2"}],
                                                             "remark": "done\ud83d", "note": "x\x00y"}, t0)])
        check("a card pushed now with half an emoji and a NUL is taken (%s)" % st, st == 200, str(body)[:160])
        try:
            with psycopg.connect(url) as c:
                got = c.execute("SELECT data::jsonb->>'remark', data::jsonb->>'note' FROM records "
                                "WHERE store='jobcards' AND id='jc-new'").fetchone()
        except psycopg.Error as e:
            got = type(e).__name__
        check("  ...and stored as jsonb Postgres reads: %r" % (got,), got == ("done\ufffd", "xy"))
        try:
            got, _ = srv.drain(m2, at_m2)
        except RuntimeError as e:
            got = {}
            print("        " + str(e)[:160])
        check("  ...and mechanic u-m2, who is on it, pulls it", "jobcards|jc-new" in got, str(sorted(got))[:160])
    finally:
        srv.stop()

    print("\nP1. A stop arrival is checked for a duplicate through the window, on Postgres too")
    name, url = scratch_db("triplog")
    srv = Server(url)
    try:
        owner, d1 = srv.login("u-owner"), srv.login("u-d1")
        t0 = int(time.time() * 1000)
        mid = t0 - t0 % 86400000
        st, body = srv.push(owner, [rec("drivers", "crew-p1", {"name": "D1", "userId": "u-d1", "busId": "b1",
                                                                "status": "active"}, t0)])
        check("u-d1 is given bus b1 (%s)" % st, st == 200 and body.get("applied") == 1, str(body)[:160])
        day = time.strftime("%Y-%m-%d", time.gmtime(t0 / 1000))
        back = time.strftime("%Y-%m-%d", time.gmtime((mid - 10 * 86400000) / 1000))
        arrival = {"routeId": "r1", "busId": "b1", "stopId": "s1", "day": day, "at": t0}
        # As earlier pushes left them: one logged at 00:10 in India (18:40 the evening before, in UTC),
        # one for a day ten days back, one with no stamp, and a thousand from a month back on other buses.
        seeded = [("tl-ist", dict(arrival, stopId="s2"), mid - 330 * 60000 + 600000),
                  ("tl-back", dict(arrival, stopId="s3", day=back), mid - 10 * 86400000 + 3600000),
                  ("tl-null", dict(arrival, stopId="s4"), None)]
        for n in range(1000):
            at = mid - (30 + n % 20) * 86400000 + 3600000
            seeded.append(("tl-old-%d" % n, dict(arrival, busId="b%d" % (5 + n % 30), stopId="s%d" % (n % 20),
                                                 day=time.strftime("%Y-%m-%d", time.gmtime(at / 1000)), at=at), at))
        with psycopg.connect(url) as c:
            top = c.execute("SELECT COALESCE(MAX(rev),0) FROM records").fetchone()[0]
            c.cursor().executemany("INSERT INTO records(store,id,data,updatedAt,rev) VALUES('triplog',%s,%s,%s,%s)",
                                   [(rid, json.dumps(dict(d, id=rid)), upd, top + 1 + n)
                                    for n, (rid, d, upd) in enumerate(seeded)])
        st, body = srv.push(d1, [rec("triplog", "tl-1", arrival, t0)])
        check("a driver logs their own bus's stop (%s)" % st,
              st == 200 and body.get("applied") == 1 and not body.get("refused"), str(body)[:160])
        for n, (label, data) in enumerate((("the same stop on the same day", arrival),
                                           ("one logged just after midnight in India, stamped the day before in UTC",
                                            dict(arrival, stopId="s2")),
                                           ("one for a day ten days back", dict(arrival, stopId="s3", day=back)),
                                           ("one stored with no stamp", dict(arrival, stopId="s4")))):
            # One record, refused: 403, the shape older phones read to quarantine it.
            st, body = srv.push(d1, [rec("triplog", "tl-dup-%d" % n, data, t0)])
            why = [r.get("reason") for r in body.get("refused") or []] if isinstance(body, dict) else body
            check("%s is refused as already logged (%s)" % (label, st),
                  st == 403 and why == ["this stop is already logged for today"], str(body)[:160])
        st, body = srv.push(d1, [rec("triplog", "tl-2", dict(arrival, stopId="s9"), t0)])
        check("another stop the same day is taken (%s)" % st,
              st == 200 and body.get("applied") == 1 and not body.get("refused"), str(body)[:160])
    finally:
        srv.stop()

    print("\nW3. A mechanic taken off a job card is sent the change, through Postgres's own query")
    name, url = scratch_db("unassign")
    srv = Server(url)
    try:
        sup, m1, m3 = srv.login("u-sup"), srv.login("u-m1"), srv.login("u-m3")
        t0 = int(time.time() * 1000)
        card = {"busId": "b1", "problem": "gearbox", "status": "open", "assignees": [{"userId": "u-m1"}]}
        st, body = srv.push(sup, [rec("jobcards", "jc-r", card, t0)])
        check("the supervisor gives a card to u-m1 (%s)" % st, st == 200 and body.get("applied") == 1, str(body)[:160])
        had, at_m1 = srv.drain(m1)
        _, at_m3 = srv.drain(m3)
        check("u-m1 has it", "jobcards|jc-r" in had, str(sorted(had))[:160])
        st, body = srv.push(sup, [rec("jobcards", "jc-r", dict(card, assignees=[{"userId": "u-m2"}]), t0 + 1000)])
        check("and moves it to u-m2 (%s)" % st, st == 200 and body.get("applied") == 1, str(body)[:160])
        got, end = srv.drain(m1, at_m1)
        crew = ((got.get("jobcards|jc-r") or {}).get("data") or {}).get("assignees")
        check("u-m1's next pull sends them the change, naming u-m2 and not them (cursor %s -> %s)" % (at_m1, end),
              crew == [{"userId": "u-m2"}], str(sorted(got))[:160])
        got, _ = srv.drain(m3, at_m3)
        check("u-m3, never on it, is not sent it", "jobcards|jc-r" not in got, str(sorted(got))[:160])
    finally:
        srv.stop()

    print("\nD2. An edit made on an old copy keeps the newer values of the fields it never touched")
    name, url = scratch_db("oldcopy")
    srv = Server(url)
    try:
        tok = {u: srv.login(u) for u in ("u-owner", "u-sup", "u-store", "u-m1", "u-d1")}

        def ms():
            time.sleep(0.003)
            return int(time.time() * 1000)

        def row_of(store, rid):
            with psycopg.connect(url) as c:
                got = c.execute("SELECT data, updatedAt FROM records WHERE store=%s AND id=%s", (store, rid)).fetchone()
            return (json.loads(got[0]), got[1]) if got else (None, None)

        def send(who, store, data, upd, **pair):
            r = dict(rec(store, data["id"], data, upd), **pair)
            st, body = srv.push(tok[who], [r])
            return st, body if isinstance(body, dict) else {"raw": body}

        def landed(answer):
            st, body = answer
            return st == 200 and body.get("applied") == 1 and not body.get("refused")

        def open_card(rid, **kw):
            d = dict({"id": rid, "busId": "b1", "problem": "AC not cooling", "status": "open", "remark": "",
                      "notes": "", "assignees": [{"userId": "u-m1"}], "labourHours": 0, "partRequests": [],
                      "beforePhotos": ["/uploads/b.jpg"], "afterPhotos": ["/uploads/a.jpg"]}, **kw)
            assert landed(send("u-owner", "jobcards", d, ms())), rid
            return row_of("jobcards", rid)

        def close_card(rid, copy, base):
            assert landed(send("u-sup", "jobcards", dict(copy, status="done"), ms(), base=base, touched=["status"]))

        for newer in (True, False):
            rid = "jc-7-%s" % ("new" if newer else "old")
            copy, base = open_card(rid)
            edited = None if newer else ms()
            close_card(rid, copy, base)
            a = send("u-m1", "jobcards", dict(copy, notes="compressor clutch replaced"), edited or ms(),
                     base=base, touched=["notes"])
            got, _ = row_of("jobcards", rid)
            check("the auditor's case, the phone's stamp %s than the close: applied, the close stays, the note "
                  "lands" % ("newer" if newer else "older"),
                  landed(a) and got["status"] == "done" and got.get("closedBy") == "u-sup"
                  and got.get("notes") == "compressor clutch replaced", "%s %s" % (a, got))
        copy, base = open_card("jc-a")
        s = send("u-store", "jobcards", dict(copy, partRequests=[{"id": "pr-1", "partId": "p-1", "qty": 1}]), ms(),
                 base=base, touched=["partRequests"])
        m = send("u-m1", "jobcards", dict(copy, notes="needs a new belt", labourHours=4), ms(), base=base,
                 touched=["labourHours", "notes"])
        got, _ = row_of("jobcards", "jc-a")
        check("(A) notes and labour hours offline while the store adds a part request: all three land",
              landed(s) and landed(m) and got.get("notes") == "needs a new belt" and got.get("labourHours") == 4
              and [p.get("id") for p in got.get("partRequests") or []] == ["pr-1"], "%s %s %s" % (s, m, got))
        copy, base = open_card("jc-b")
        close_card("jc-b", copy, base)
        m = send("u-m1", "jobcards", dict(copy, labourHours=4), ms(), base=base, touched=["labourHours"])
        got, _ = row_of("jobcards", "jc-b")
        check("(B) only labour hours offline while the supervisor closes: both land, nothing refused",
              landed(m) and got["status"] == "done" and got.get("labourHours") == 4, "%s %s" % (m, got))
        # R2-2 (review of 18 Dec): fields outside the R list keep their newer value as well. The reviewer's
        # scenario B: the store issues a part on its copy, the supervisor moves the card to u-m2 meanwhile.
        copy, base = open_card("jc-move", assignedTo="u-m1", remark="r0")
        to_m2 = dict(copy, assignees=[{"userId": "u-m2"}], assignedTo="u-m2", remark="moved", priority="high")
        assert landed(send("u-sup", "jobcards", to_m2, ms(), base=base,
                           touched=["assignedTo", "assignees", "priority", "remark"]))
        s = send("u-store", "jobcards", dict(copy, partsUsed=[{"partId": "p-x", "qty": 1}]), ms(), base=base,
                 touched=["partsUsed"])
        got, _ = row_of("jobcards", "jc-move")
        check("R2-2: the store's part issue on a copy of a card moved since lands, and the card stays with u-m2",
              landed(s) and got.get("assignees") == [{"userId": "u-m2"}] and got.get("assignedTo") == "u-m2"
              and got.get("remark") == "moved" and got.get("prevAssignees") == ["u-m1"]
              and [p.get("partId") for p in got.get("partsUsed") or []] == ["p-x"], "%s %s" % (s, got))
        copy, base = open_card("jc-bus")
        assert landed(send("u-sup", "jobcards", dict(copy, busId="b2"), ms(), base=base, touched=["busId"]))
        m = send("u-m1", "jobcards", dict(copy, notes="belt replaced"), ms(), base=base, touched=["notes"])
        got, _ = row_of("jobcards", "jc-bus")
        check("R2-2: a note on a copy of a card moved to another bus since lands, and the card stays on that bus",
              landed(m) and got.get("busId") == "b2" and got.get("notes") == "belt replaced", "%s %s" % (m, got))
        assert landed(send("u-owner", "buses", {"id": "b-doc", "regNo": "RJ14 PA 7", "company": "Volvo",
                                                "odoBroken": False, "docs": [{"type": "insurance", "number": "P-1",
                                                                              "expiry": "2026-12-31"}]}, ms()))
        copy, base = row_of("buses", "b-doc")
        assert landed(send("u-owner", "buses", dict(copy, odoBroken=True, docs=[
            {"type": "insurance", "number": "P-1", "expiry": "2027-12-31"}]), ms(), base=base,
            touched=["docs", "odoBroken"]))
        a = send("u-sup", "buses", dict(copy, company="Eicher"), ms(), base=base, touched=["company"])
        got, _ = row_of("buses", "b-doc")
        check("R2-2: a company on a copy of a bus whose paper was renewed and odometer marked broken since: both stay",
              landed(a) and got.get("company") == "Eicher" and got.get("odoBroken") is True
              and [d.get("expiry") for d in got.get("docs") or []] == ["2027-12-31"], "%s %s" % (a, got))
        assert landed(send("u-owner", "drivers", {"id": "d-back", "name": "Mohan", "phone": "9000000011",
                                                  "status": "left", "leftAt": ms()}, ms()))
        copy, base = row_of("drivers", "d-back")
        back = dict(copy, status="active", leftAt=None, rejoinedAt=ms())
        assert landed(send("u-owner", "drivers", back, ms(), base=base, touched=["leftAt", "rejoinedAt", "status"]))
        a = send("u-sup", "drivers", dict(copy, phone="9000000012"), ms(), base=base, touched=["phone"])
        got, _ = row_of("drivers", "d-back")
        check("R2-2: a phone number on a copy from before its person was brought back lands, and they stay back",
              landed(a) and got.get("phone") == "9000000012" and got.get("status") == "active", "%s %s" % (a, got))
        assert landed(send("u-owner", "buses", {"id": "b-odo", "regNo": "RJ14 PA 8", "company": "Volvo",
                                                "odometer": 50000, "odoBroken": True, "odoBrokenAt": ms()}, ms()))
        copy, base = row_of("buses", "b-odo")
        assert landed(send("u-owner", "buses", dict(copy, odometer=50500), ms(), base=base, touched=["odometer"]))
        mended = dict({k: v for k, v in copy.items() if k not in ("odoBrokenAt", "odometer")}, odoBroken=False)
        a = send("u-sup", "buses", mended, ms(), base=base, touched=["odoBroken", "odoBrokenAt", "odometer"])
        got, _ = row_of("buses", "b-odo")
        check("a field named and not sent stays removed; a reading named and not sent is the larger, stored one",
              landed(a) and got.get("odoBroken") is False and "odoBrokenAt" not in got
              and got.get("odometer") == 50500, "%s %s" % (a, got))
        copy, base = open_card("jc-note-v")
        cur, at = row_of("jobcards", "jc-note-v")
        assert landed(send("u-sup", "jobcards", dict(cur, status="done"), ms(), base=at, touched=["status"]))
        cur, at = row_of("jobcards", "jc-note-v")
        assert landed(send("u-owner", "jobcards", dict(cur, status="verified"), ms(), base=at, touched=["status"]))
        m = send("u-m1", "jobcards", dict(copy, notes="gas topped up"), ms(), base=base, touched=["notes"])
        got, _ = row_of("jobcards", "jc-note-v")
        check("a mechanic's note on an open copy of a card signed off since: lands, as on the latest copy, signed off",
              landed(m) and got.get("notes") == "gas topped up" and got.get("status") == "verified"
              and got.get("closedBy") == "u-sup" and got.get("verifiedBy") == "u-owner", "%s %s" % (m, got))
        # R2-4 (review of 18 Dec): a desk's remark on its open copy of a card closed and signed off since. A
        # supervisor may re-open a signed-off card, so the desk's "open" judged as sent would be one.
        for newer in (True, False):
            rid = "jc-desk-%s" % ("new" if newer else "old")
            desk, base = open_card(rid)
            edited = None if newer else ms()
            cur, at = row_of("jobcards", rid)
            assert landed(send("u-sup", "jobcards", dict(cur, status="done"), ms(), base=at, touched=["status"]))
            cur, at = row_of("jobcards", rid)
            assert landed(send("u-owner", "jobcards", dict(cur, status="verified"), ms(), base=at,
                               touched=["status"]))
            signed, _ = row_of("jobcards", rid)
            a = send("u-sup", "jobcards", dict(desk, remark="desk note"), edited or ms(), base=base,
                     touched=["remark"])
            got, _ = row_of("jobcards", rid)
            check("R2-4: a desk's remark on the open copy of a card closed and signed off since, stamped %s than "
                  "both: lands, the card closed and signed off as it was" % ("newer" if newer else "older"),
                  landed(a) and got.get("remark") == "desk note" and all(
                      got.get(k) == signed.get(k) for k in ("status", "closedBy", "closedAt", "verifiedBy",
                                                            "verifiedAt")), "%s %s" % (a, got))
        # R2-1: a departure stands against a copy from before it, the status named or not.
        assert landed(send("u-owner", "drivers", {"id": "d-left", "name": "Bhola", "phone": "9000000021",
                                                  "busId": "b2", "status": "active"}, ms()))
        copy, base = row_of("drivers", "d-left")
        assert landed(send("u-owner", "drivers", dict(copy, status="left", busId=None, leftAt=ms(),
                                                      leftReasonKey="resigned", leftReason="Resigned"), ms(),
                           base=base, touched=["busId", "leftAt", "leftReason", "leftReasonKey", "status"]))
        gone, _ = row_of("drivers", "d-left")
        a = send("u-sup", "drivers", dict(copy, phone="9000000022", status="active"), ms(), base=base,
                 touched=["phone", "status"])
        got, _ = row_of("drivers", "d-left")
        check("R2-1: a phone number on a copy from before its person left, the status named: lands, and they "
              "stay left", landed(a) and got.get("phone") == "9000000022" and all(
                  got.get(k) == gone.get(k) for k in ("status", "busId", "leftAt", "leftReasonKey", "leftReason")),
              "%s left %s, stored %s" % (a, gone, got))
        copy, base = open_card("jc-two-bus")
        assert landed(send("u-owner", "jobcards", dict(copy, busId="b2"), ms(), base=base, touched=["busId"]))
        a = send("u-sup", "jobcards", dict(copy, busId="b3"), ms(), base=base, touched=["busId"])
        check("a field outside the R list that both changed: the phone that names it, arriving later, keeps its value",
              landed(a) and row_of("jobcards", "jc-two-bus")[0].get("busId") == "b3", str(a))
        copy, base = open_card("jc-tomb")
        edited = ms()
        assert landed(send("u-owner", "jobcards", dict(copy, _deleted=True), ms()))
        st, out = send("u-owner", "jobcards", dict(copy, notes="late note"), edited, base=base, touched=["notes"])
        check("onto a deleted card, stamped older: refused stale as on bc79b27, the card still deleted (%s)" % st,
              [x.get("reason") for x in out.get("refused") or []] == ["stale"]
              and row_of("jobcards", "jc-tomb")[0].get("_deleted") is True, str(out))
        st, out = send("u-m1", "jobcards", dict(copy, notes="late note"), ms(), base=base, touched=["notes"])
        check("a mechanic's, stamped after the delete: refused, as only somebody who may delete a card brings it "
              "back (W1) (%s)" % st,
              [x.get("reason") for x in out.get("refused") or []]
              == ["this was deleted, and only someone who may delete it can bring it back"]
              and row_of("jobcards", "jc-tomb")[0].get("_deleted") is True, str(out))
        a = send("u-owner", "jobcards", dict(copy, notes="kept after all"), ms(), base=base, touched=["notes"])
        got, _ = row_of("jobcards", "jc-tomb")
        check("the owner's, stamped after the delete: brings it back as sent, as on bc79b27",
              landed(a) and not got.get("_deleted") and got.get("notes") == "kept after all", "%s %s" % (a, got))
        copy, base = open_card("jc-c")
        a = send("u-sup", "jobcards", dict(copy, remark="check the belt"), ms(), base=base, touched=["remark"])
        b = send("u-m1", "jobcards", dict(copy, notes="belt replaced"), ms(), base=base, touched=["notes"])
        got, _ = row_of("jobcards", "jc-c")
        check("two devices, different R fields, one base: both land", landed(a) and landed(b)
              and got.get("remark") == "check the belt" and got.get("notes") == "belt replaced", str(got))
        copy, base = open_card("jc-d")
        second = ms()
        a = send("u-owner", "jobcards", dict(copy, remark="first"), ms(), base=base, touched=["remark"])
        b = send("u-sup", "jobcards", dict(copy, remark="second"), second, base=base, touched=["remark"])
        got, _ = row_of("jobcards", "jc-d")
        check("the same R field from both, the later push stamped older: the later push wins",
              landed(a) and landed(b) and got.get("remark") == "second", "%s %s" % (b, got))
        assert landed(send("u-owner", "drivers", {"id": "d-1", "name": "Ramlal", "busId": "b1", "status": "active"},
                           ms()))
        t0 = ms()
        assert landed(send("u-sup", "gatechecks", {"id": "gc-1", "busId": "b1", "driverId": "d-1", "status": "open",
                                                   "startedAt": t0, "items": {"ac": {"ok": False, "note": "warm"}}},
                           t0))
        copy, base = row_of("gatechecks", "gc-1")
        assert landed(send("u-sup", "gatechecks", dict(copy, items={"ac": {"ok": True, "photo": "/uploads/ac.jpg"}}),
                           ms(), base=base, touched=["items"]))
        a = send("u-sup", "gatechecks", dict(copy, serviceId="svc-9"), ms(), base=base, touched=["serviceId"])
        got, _ = row_of("gatechecks", "gc-1")
        check("a gate check's items, not named, are the stored ones: a desk on the old copy does not undo a re-check",
              landed(a) and got.get("serviceId") == "svc-9" and got["items"]["ac"].get("ok") is True, str(got))
        every = {k: ({"ok": True, "photo": "/uploads/%s.jpg" % k} if ph else {"ok": True}) for k, ph in S.GATE_ITEMS}
        t0 = ms()
        assert landed(send("u-sup", "gatechecks", {"id": "gc-f3", "busId": "b1", "driverId": "d-1", "status": "open",
                                                   "startedAt": t0, "items": every}, t0))
        copy, base = row_of("gatechecks", "gc-f3")
        assert landed(send("u-sup", "gatechecks", dict(copy, items=dict(every, ac={"ok": False, "note": "warm"})),
                           ms(), base=base, touched=["items"]))
        st, out = send("u-sup", "gatechecks", dict(copy, status="released"), ms(), base=base, touched=["status"])
        got, _ = row_of("gatechecks", "gc-f3")
        check("F3: releasing the bus from a desk's old copy where every item passed, the AC failed since: refused "
              "as on the latest copy, the check open (%s)" % st,
              [x.get("reason") for x in out.get("refused") or []] == ["a bus can only be released when every item passed"]
              and got.get("status") == "open" and not got.get("releasedAt"), "%s %s" % (out, got))
        assert landed(send("u-sup", "gatechecks", dict(got, items=every), ms(), base=row_of("gatechecks", "gc-f3")[1],
                           touched=["items"]))
        a = send("u-sup", "gatechecks", dict(copy, status="released"), ms(), base=base, touched=["status"])
        got, _ = row_of("gatechecks", "gc-f3")
        check("  ...and once the AC is re-checked, the same release from the old copy lands, on the stored items",
              landed(a) and got.get("status") == "released" and got.get("releasedAt")
              and got["items"]["ac"].get("ok") is True, "%s %s" % (a, got))
        # Contract 4.7, amendment of 22 Dec: a go or a hold is about the sending the office looked at.
        def step(who, rid, **change):
            """`who`, holding the latest copy of the check, changes `change`; the stored copy and its stamp."""
            copy, base = row_of("gatechecks", rid)
            a = send(who, "gatechecks", dict(copy, **change), ms(), base=base, touched=sorted(change))
            assert landed(a), a
            return row_of("gatechecks", rid)

        named = ["decision", "status"]
        ac_failed = dict(every, ac={"ok": False, "note": "warm"})
        for status, reason in (("approved", "AC is fine for one trip"), ("held", "fix the AC first")):
            rid, t0 = "gc-again-" + status, ms()
            assert landed(send("u-sup", "gatechecks", {"id": rid, "busId": "b1", "driverId": "d-1", "status": "open",
                                                       "startedAt": t0, "items": ac_failed}, t0))
            first, base = step("u-sup", rid, status="awaiting")
            step("u-owner", rid, status="held", decision={"reason": "AC not cold"})
            step("u-sup", rid, status="awaiting", items=dict(every, tyres={"ok": False, "note": "worn"}))
            second = row_of("gatechecks", rid)
            st, out = send("u-owner", "gatechecks", dict(first, status=status, decision={"reason": reason}), ms(),
                           base=base, touched=named)
            check("a check %s on the copy of its first sending, held, re-checked and sent again since: refused, "
                  "saying so, the check as it was (%s)" % (status, st),
                  [x.get("reason") for x in out.get("refused") or []]
                  == ["this check was sent again after you opened it: look at it again, then decide"]
                  and row_of("gatechecks", rid) == second, "%s %s" % (out, row_of("gatechecks", rid)))
            a = send("u-owner", "gatechecks", dict(second[0], status=status, decision={"reason": reason}), ms(),
                     base=second[1], touched=named)
            got, _ = row_of("gatechecks", rid)
            check("  ...and on the second sending the same decision lands",
                  landed(a) and got.get("status") == status and got["decision"].get("reason") == reason,
                  "%s %s" % (a, got))
        assert landed(send("u-owner", "drivers", {"id": "d-dr", "name": "Kesar", "busId": "b3", "status": "active",
                                                  "userId": "u-d1"}, ms()))
        t0 = ms()
        assert landed(send("u-d1", "gatechecks", {"id": "gc-svc", "busId": "b3", "driverId": "d-dr", "status": "open",
                                                  "startedAt": t0, "items": ac_failed}, t0))
        first, base = step("u-d1", "gc-svc", status="awaiting")
        step("u-d1", "gc-svc", serviceId="svc-7")
        a = send("u-owner", "gatechecks", dict(first, status="approved", decision={"reason": "seen at the gate"}),
                 ms(), base=base, touched=named)
        got, _ = row_of("gatechecks", "gc-svc")
        check("a go on a copy from before the driver named the service, the sending the same: lands, the service kept",
              landed(a) and got.get("status") == "approved" and got.get("serviceId") == "svc-7", "%s %s" % (a, got))
        for label, pair in (("base and no touched", lambda b: {"base": b}),
                            ("touched that is text", lambda b: {"base": b, "touched": "notes"})):
            rid = "jc-x-" + label.split()[-1]
            copy, base = open_card(rid)
            close_card(rid, copy, base)
            a = send("u-m1", "jobcards", dict(copy, notes="compressor clutch replaced"), ms(), **pair(base))
            got, _ = row_of("jobcards", rid)
            check("%s: exactly as before, applied with the close undone" % label,
                  landed(a) and got["status"] == "open", "%s %s" % (a, got))
        for n, (label, pair, stale) in enumerate((("no base", lambda b: {}, True),
                                                  ("base and touched", lambda b: {"base": b, "touched": ["company"]},
                                                   False),
                                                  ("a delete with base and touched",
                                                   lambda b: {"base": b, "touched": []}, True))):
            rid = "b-s-%d" % n
            assert landed(send("u-owner", "buses", {"id": rid, "regNo": "RJ14 PA 2", "company": "Volvo"}, ms()))
            copy, base = row_of("buses", rid)
            edited = ms()
            assert landed(send("u-sup", "buses", dict(copy, regNo="RJ14 PA 3"), ms(), base=base, touched=["regNo"]))
            body = dict(copy, company="Eicher", **({"_deleted": True} if "delete" in label else {}))
            st, out = send("u-owner", "buses", body, edited, **pair(base))
            got, _ = row_of("buses", rid)
            if stale:
                check("a bus written on an old copy, stamped older, %s: refused stale as before (%s)" % (label, st),
                      [x.get("reason") for x in out.get("refused") or []] == ["stale"] and got["company"] == "Volvo"
                      and not got.get("_deleted"), "%s %s" % (out, got))
            else:
                check("the same with base and touched: lands, the newer registration kept",
                      landed((st, out)) and got["regNo"] == "RJ14 PA 3" and got["company"] == "Eicher", str(got))
        got, now_at = row_of("buses", "b-s-1")
        a = send("u-owner", "buses", dict(got, model="9400"), now_at - 50, base=now_at, touched=["model"])
        after, at = row_of("buses", "b-s-1")
        check("base equal to the stored stamp, the phone's own stamp older: lands, stamped just above the row",
              landed(a) and after["model"] == "9400" and at == now_at + 1,
              "%s %s at %s, was %s" % (a, after, at, now_at))
        got, now_at = row_of("buses", "b-s-1")
        a = send("u-owner", "buses", dict(got, model="9600"), now_at - 50, base=now_at - 1, touched=["model"])
        check("base one below it is an old copy: lands", landed(a) and row_of("buses", "b-s-1")[0]["model"] == "9600",
              str(a))
        # A field a role never receives cannot be removed by naming it. No role that writes these stores is sent
        # a redacted copy of one today; the storekeeper, who is sent a bus without its crew phone, is let write
        # buses on a second server on this database, for this check alone.
        assert landed(send("u-owner", "buses", {"id": "b-red", "regNo": "RJ14 PA 11", "company": "Volvo",
                                                "crewPhone": "9000000099"}, ms()))
        red = Server(url, extra={"GS_TEST_ALSO_WRITE": "buses:store"})
        try:
            store_tok = red.login("u-store")
            pulled, _ = red.drain(store_tok)
            seen = (pulled.get("buses|b-red") or {}).get("data") or {}
            _, at = row_of("buses", "b-red")
            check("the storekeeper's pull of the bus has no crew phone", seen and "crewPhone" not in seen, str(seen))
            sent = dict({k: v for k, v in seen.items() if k != "_redacted"}, company="Eicher")
            st, out = red.push(store_tok, [dict(rec("buses", "b-red", sent, ms()), base=at,
                                                touched=["company", "crewPhone"])])
            got, _ = row_of("buses", "b-red")
            check("its copy sent back with the crew phone named as removed: lands, and the crew phone is still "
                  "there (%s)" % st, st == 200 and isinstance(out, dict) and out.get("applied") == 1
                  and got.get("crewPhone") == "9000000099" and got.get("company") == "Eicher", "%s %s" % (out, got))
        finally:
            red.stop()
        with psycopg.connect(url) as c:
            leaked = [i for i, d in c.execute("SELECT id, data FROM records").fetchall()
                      if {"base", "touched"} & set(json.loads(d) if d.startswith("{") else {})]
        check("base and touched are stored in no record", not leaked, str(leaked[:5]))
        got, _ = srv.drain(tok["u-m1"])
        card = (got.get("jobcards|jc-7-new") or {}).get("data") or {}
        check("the mechanic's pull brings the merged card: done, with their note",
              card.get("status") == "done" and card.get("notes") == "compressor clutch replaced", str(card)[:200])

        print("\nW2. A reading corrected downward on the latest copy, by the owner or a supervisor")

        def correct(who, store, rid, change, old=False, alone=False):
            copy, at = row_of(store, rid)
            pair = {"base": at - 1 if old else at} if alone else {"base": at - 1 if old else at,
                                                                     "touched": sorted(change)}
            answer = send(who, store, dict(copy, **change), ms(), **pair)
            return answer, row_of(store, rid)[0]

        assert landed(send("u-owner", "buses", {"id": "b-w", "regNo": "RJ14 PA 9", "odometer": 1250000,
                                                "lastServiceOdo": 1240000}, ms()))
        a, got = correct("u-owner", "buses", "b-w", {"odometer": 125000, "lastServiceOdo": 124000})
        check("the owner puts a typed odometer 1,250,000 down to 125,000, and the last service with it",
              landed(a) and got["odometer"] == 125000 and got["lastServiceOdo"] == 124000, str(got))
        a, got = correct("u-sup", "buses", "b-w", {"odometer": 120000})
        check("a supervisor puts it down again: it stays, a bus's own reading is the owner's to put down (22 Dec)",
              landed(a) and got["odometer"] == 125000, str(got))
        a, got = correct("u-owner", "buses", "b-w", {"odometer": 121000, "odoFix": {"was": 125000, "svcWas": None, "at": ms()}},
                         old=True)
        check("the owner does on an old copy, saying which number was wrong: 121,000", landed(a) and got["odometer"] == 121000, str(got))
        whole = {k: v for k, v in dict(got, odometer=125000).items() if k != "odoFix"}
        a = send("u-sup", "buses", whole, ms())
        got = row_of("buses", "b-w")[0]
        check("  ...and an old phone's whole copy does not raise it to that number again",
              landed(a) and got["odometer"] == 121000 and got["odoFix"]["was"] == 125000, "%s %s" % (a, got))
        for n, (who, old, alone, want) in enumerate((("u-sup", False, False, 4), ("u-m1", False, False, 10),
                                                     ("u-owner", True, False, 10), ("u-owner", False, True, 10))):
            rid = "jc-w-%d" % n
            open_card(rid, labourHours=10)
            a, got = correct(who, "jobcards", rid, {"labourHours": 4}, old=old, alone=alone)
            check("labour hours 10 put down to 4 by %s%s: stored %d" % (
                      who, " on an old copy" if old else " with base and no touched" if alone else "", want),
                  landed(a) and got.get("labourHours") == want, "%s %s" % (a, got.get("labourHours")))

        print("\nSent again. A push whose answer was lost is taken as the write that landed, and changes nothing")

        def as_stored(r):
            with psycopg.connect(url) as c:
                return c.execute("SELECT data, updatedAt, rev FROM records WHERE store=%s AND id=%s",
                                 (r["store"], r["id"])).fetchone()

        def same(label, who, r):
            before = as_stored(r)
            a = srv.push(tok[who], [r])
            check(label, landed(a) and as_stored(r) == before, "%s %s, was %s" % (a, as_stored(r), before))

        def twice(label, who, store, data, paired, held=None):
            """`who` saves `data`, made from the stored copy or from `held`, and their phone sends it twice."""
            copy, base = held or row_of(store, data["id"])
            r = rec(store, data["id"], data, ms())
            if paired and store in S._PAIRED_STORES:
                r.update(base=base or 0, touched=sorted(k for k in set(copy or {}) | set(data) if k not in S._META
                                                        and (copy or {}).get(k) != data.get(k)))
            a = srv.push(tok[who], [r])
            if landed(a):
                same(label, who, r)
            else:
                check(label, False, "the first push did not land: %s" % (a,))
            return r

        for paired in (False, True):
            how = "with base and touched" if paired else "without them"
            for who, bus, driver in (("u-sup", "b1", "d-1"), ("u-d1", "b3", "d-dr")):
                rid = "gc-2x-%s-%d" % (who, paired)

                def now_held(**change):
                    return dict(row_of("gatechecks", rid)[0], **change)
                twice("%s starts a gate check, %s" % (who, how), who, "gatechecks", {
                    "id": rid, "busId": bus, "driverId": driver, "status": "open", "startedAt": ms(), "items": {}}, paired)
                twice("  ...answers its items, the AC failed", who, "gatechecks", now_held(items=ac_failed), paired)
                sending = twice("  ...sends it to the office", who, "gatechecks", now_held(status="awaiting"), paired)
                twice("  ...the owner holds it", "u-owner", "gatechecks", now_held(
                    status="held", decision={"reason": "AC first"}), paired)
                same("  ...the sending again after that: the hold stands", who, sending)
                twice("  ...%s re-checks and releases it" % who, who, "gatechecks", now_held(
                    status="released", items=every), paired)
            rid = "jc-2x-%d" % paired
            copy, base = open_card(rid)
            closed_at = ms()
            twice("u-sup closes a job card, %s" % how, "u-sup", "jobcards", dict(copy, status="done", closedAt=closed_at), paired)
            twice("  ...the owner signs it off", "u-owner", "jobcards", dict(
                row_of("jobcards", rid)[0], status="verified", verifiedBy="u-owner", verifiedAt=ms()), paired)
        twice("a remark on the copy from before the close, with base and touched", "u-sup", "jobcards", dict(
            copy, remark="belt ordered"), True, held=(copy, base))
        twice("a check-in an hour ahead, which the server timed", "u-d1", "attendance", {
            "id": "a-2x", "type": "in", "at": ms() + 3600000}, False)
        twice("the night list", "u-owner", "nightlist", {
            "id": "nl-2026-12-21", "date": "2026-12-21", "buses": {"b1": {"running": True}}}, False)
        for crew_id in ("d-1", "d-dr"):
            twice("a name on redBus said to be %s" % crew_id, "u-owner", "rbalias", {
                "id": S._alias_id("KESAR", "b1"), "name": "KESAR", "regNo": "b1", "role": "driver", "status": "crew",
                "crewId": crew_id}, False)
    finally:
        srv.stop()

    print("\nS5. Bursts of wrong PINs for one login, sent at once to six containers")
    name, url = scratch_db("login")
    srvs = [Server(url) for _ in range(6)]
    try:
        checked = []
        for uid in ("u-m1", "u-m2", "u-m3", "u-d1"):
            wrong = [p for p in (S.random_pin() for _ in range(400)) if p != PINS[uid]][:24]
            seen, mu, go = collections.Counter(), threading.Lock(), threading.Barrier(24)

            def guess(i, uid=uid, wrong=wrong, seen=seen, mu=mu, go=go):
                go.wait()
                st, _ = srvs[i % len(srvs)].req("POST", "/auth/login", {"userId": uid, "pin": wrong[i]})
                with mu:
                    seen[st] += 1
            ths = [threading.Thread(target=guess, args=(i,)) for i in range(24)]
            for t in ths:
                t.start()
            for t in ths:
                t.join()
            checked.append(seen[401])
            check("%s: 24 wrong PINs, each answered: %d checked, %d told to wait" % (uid, seen[401], seen[429]),
                  seen[401] + seen[429] == 24, "answers %s" % dict(seen))
        check("no burst had more than %d PINs checked (per burst: %s)" % (S.MAX_FAILS, checked),
              all(n <= S.MAX_FAILS for n in checked))
    finally:
        for sv in srvs:
            sv.stop()

    print("\nAsked twice. The same new login asked for at four containers at once")
    name, url = scratch_db("newlogin")
    srvs = [Server(url, extra={"GS_TEST_SLOW_PIN": "0.03"}) for _ in range(4)]
    try:
        tok = srvs[0].login("u-owner")
        for n in range(3):
            form = {"name": "Asked Twice %d" % n, "role": "store", "pin": S.random_pin(), "key": "%032x" % (n + 1)}
            go, got = threading.Barrier(4), []

            def ask(sv, form=form, go=go, got=got):
                go.wait()
                got.append(sv.req("POST", "/auth/users", form, token=tok))
            ths = [threading.Thread(target=ask, args=(sv,)) for sv in srvs]
            for t in ths:
                t.start()
            for t in ths:
                t.join()
            with psycopg.connect(url) as c:
                made = [r[0] for r in c.execute("SELECT id FROM users WHERE name=%s", (form["name"],)).fetchall()]
            check("%d. all four are answered 200 with the one login there is" % (n + 1),
                  len(made) == 1 and [st for st, _b in got] == [200] * 4 and {b["user"]["id"] for _st, b in got} == set(made),
                  "answers %s, %d login(s)" % (sorted(str(st) for st, _b in got), len(made)))
    finally:
        for sv in srvs:
            sv.stop()

    print("\nOwn PIN. One person's PIN changed at two containers at once")
    name, url = scratch_db("ownpin")
    srvs = [Server(url, extra={"GS_TEST_SLOW_PIN": "0.05"}) for _ in range(2)]
    try:
        for n, uid in enumerate(("u-m1", "u-m2", "u-m3")):
            tok = srvs[0].login(uid)
            new = [p for p in (S.random_pin() for _ in range(40)) if p != PINS[uid]]
            new = [new[0], next(p for p in new if p != new[0])]
            go, got = threading.Barrier(2), {}

            def change(i, uid=uid, tok=tok, new=new, go=go, got=got):
                go.wait()
                got[i] = srvs[i].req("POST", "/auth/setpin", {"old": PINS[uid], "pin": new[i]}, token=tok)
            ths = [threading.Thread(target=change, args=(i,)) for i in range(2)]
            for t in ths:
                t.start()
            for t in ths:
                t.join()
            won = [i for i in got if got[i][0] == 200]
            lets_in = [srvs[0].req("POST", "/auth/login", {"userId": uid, "pin": new[i]})[0] for i in range(2)]
            # 401 for the second: its session ended with the first change, before it was looked at.
            check("%d. one is done and the other told no, and the PIN is the one that was said to be done" % (n + 1),
                  len(won) == 1 and got[1 - won[0]][0] in (401, 403) and lets_in[won[0]] == 200 and lets_in[1 - won[0]] == 401,
                  "answers %s, sign-ins %s" % ([got[i][0] for i in sorted(got)], lets_in))
            check("  ...and its token opens /pull", len(won) == 1 and srvs[1].req(
                "GET", "/pull?since=999999999", token=got[won[0]][1].get("token"))[0] == 200)
    finally:
        for sv in srvs:
            sv.stop()

    print("\nOne supplier. The same new supplier sent to two containers at once, each with a bill of its own")
    name, url = scratch_db("supplier")
    srvs = [Server(url) for _ in range(2)]
    try:
        toks = [srvs[0].login("u-store"), srvs[1].login("u-sup")]
        for n in range(3):
            go, got, what = threading.Barrier(2), {}, "Test Spares %d" % n

            def type_it(i, n=n, go=go, got=got, what=what):
                one = {"name": (what, " " + what.upper() + " ")[i], "phone": ("", "9000000001")[i], "gstin": "", "city": ("Jaipur", "")[i]}
                bill = {"supplier": one["name"], "vendorId": "v-%d-%d" % (n, i), "amount": 100, "lines": [], "paymentStatus": "pending"}
                go.wait()
                got[i] = srvs[i].push(toks[i], [rec("purchases", "pb-%d-%d" % (n, i), bill, int(time.time() * 1000)),
                                                rec("vendors", "v-%d-%d" % (n, i), one, int(time.time() * 1000))][::(1, -1)[n % 2]])
            ths = [threading.Thread(target=type_it, args=(i,)) for i in range(2)]
            for t in ths:
                t.start()
            for t in ths:
                t.join()
            with psycopg.connect(url) as c:
                both = [json.loads(r[0]) for r in c.execute(
                    "SELECT data FROM records WHERE store='vendors' AND id LIKE %s", ("v-%d-%%" % n,)).fetchall()]
                bills = [json.loads(r[0])["vendorId"] for r in c.execute(
                    "SELECT data FROM records WHERE store='purchases' AND id LIKE %s", ("pb-%d-%%" % n,)).fetchall()]
            one, fold = [v for v in both if not v.get("_deleted")], [v for v in both if v.get("_deleted")]
            check("%d. both are taken, there is one supplier with what either knew, and the other says which it is" % (n + 1),
                  all(got[i][0] == 200 and got[i][1]["applied"] == 2 for i in got) and len(one) == len(fold) == 1
                  and (one[0]["phone"], one[0]["city"]) == ("9000000001", "Jaipur") and fold[0]["sameAs"] == one[0]["id"],
                  "%s %s" % (got, both))
            check("   and both bills are that one's, %s its supplier" % ("sent before", "sent after")[n % 2],
                  len(one) == 1 and bills == [one[0]["id"]] * 2, "%s %s" % (bills, both))
    finally:
        for sv in srvs:
            sv.stop()

    print("\nR2-3. A sign-in does not wait out another container's write to put its time on the roster")
    name, url = scratch_db("stamp")
    srv = Server(url)
    try:
        def login_at(uid):
            """Sign in; (answer, ms taken, ms clock just before)."""
            before = int(time.time() * 1000)
            t0 = time.perf_counter()
            st, b = srv.req("POST", "/auth/login", {"userId": uid, "pin": PINS[uid]}, timeout=30)
            return (st, b), (time.perf_counter() - t0) * 1000, before

        def stamps(uid):
            """(users.last_login, lastLoginAt on the roster record devices pull)."""
            with psycopg.connect(url) as c:
                col = c.execute("SELECT last_login FROM users WHERE id=%s", (uid,)).fetchone()
                raw = c.execute("SELECT data FROM records WHERE store='users' AND id=%s", (uid,)).fetchone()
            return (col[0] if col else None), (json.loads(raw[0]) if raw else {}).get("lastLoginAt")

        (st, b), ms, before = login_at("u-m1")
        col, roster = stamps("u-m1")
        check("with nothing else writing, a sign-in stamps the users table and the roster record",
              st == 200 and (col or 0) >= before and (roster or 0) >= before, "%s; stamps %s, %s" % (st, col, roster))
        sup = srv.login("u-sup")

        def held(secs):
            """Another container's push, mid-transaction: it holds the lock every rev is handed out under (D4)
            until it commits, `secs` from now. A request that waits for it is slow rather than stuck."""
            other = psycopg.connect(url, autocommit=False)
            other.execute("SELECT pg_advisory_xact_lock(%d)" % S._REV_LOCK)
            letgo = threading.Timer(secs, lambda: (other.rollback(), other.close()))
            letgo.start()
            return letgo

        letgo = held(4.0)
        (st, b), ms, before = login_at("u-m2")
        col, roster = stamps("u-m2")
        letgo.join()
        check("while it holds the lock, a sign-in is answered without waiting for it (%.0f ms)" % ms,
              st == 200 and isinstance(b, dict) and b.get("token") and ms < 1500, "%s in %.0f ms" % (st, ms))
        check("  ...and its time is in the users table all the same", (col or 0) >= before, "last_login %s" % col)
        # A push to this container waits for that lock holding this container's write lock (_lock) meanwhile.
        letgo, out = held(4.0), {}
        th = threading.Thread(target=lambda: out.update(
            p=srv.push(sup, [rec("buses", "b-r23-here", {"regNo": "RJ14 R 24"}, int(time.time() * 1000))])))
        th.start()
        time.sleep(0.5)
        (st, b), ms, before = login_at("u-m3")
        th.join()
        letgo.join()
        check("beside a push of its own container that waits for it, a sign-in is answered without waiting (%.0f ms)"
              % ms, st == 200 and isinstance(b, dict) and b.get("token") and ms < 1500, "%s in %.0f ms" % (st, ms))
        check("  ...and that push lands once the lock is let go", out["p"][0] == 200 and out["p"][1].get("applied") == 1,
              "%s" % (out["p"],))
        letgo = held(2.0)
        t0 = time.perf_counter()
        pushed = srv.push(sup, [rec("buses", "b-r23", {"regNo": "RJ14 R 23"}, before)])
        waited = (time.perf_counter() - t0) * 1000
        letgo.join()
        check("a push still waits for the lock, as D4 needs, and lands once it is let go (%.0f ms)" % waited,
              pushed[0] == 200 and pushed[1].get("applied") == 1 and waited > 1500, "%s in %.0f ms" % (pushed, waited))
        (st, b), ms, before = login_at("u-m2")
        col, roster = stamps("u-m2")
        check("the next sign-in, with the lock free, puts the time on the roster record",
              st == 200 and (roster or 0) >= before, "%s; roster %s" % (st, roster))
    finally:
        srv.stop()

    print("\nR2-6. Bursts of polls on one threaded server hold no more Postgres connections than PG_MAX_CONNS")
    name, url = scratch_db("conns")
    srv = Server(url, extra={"PG_MAX_CONNS": "3"})
    try:
        toks = [srv.login(u) for u in ("u-owner", "u-sup", "u-store", "u-m1", "u-m2", "u-m3", "u-d1")]
        cursors = {t: srv.drain(t)[1] for t in toks}
        peak, done, answers = [0], threading.Event(), []

        def watch():                       # from the admin database, so this connection is not counted
            with psycopg.connect(ADMIN, autocommit=True) as c:
                while not done.is_set():
                    n = c.execute("SELECT count(*) FROM pg_stat_activity WHERE datname=%s AND backend_type='client backend'", (name,)).fetchone()[0]
                    peak[0] = max(peak[0], n)
        watcher = threading.Thread(target=watch)
        watcher.start()
        try:
            for _ in range(3):
                polls = [threading.Thread(target=lambda t=toks[i % len(toks)]: answers.append(
                    srv.req("GET", "/pull?since=%d" % cursors[t], token=t)[0])) for i in range(24)]
                for th in polls:
                    th.start()
                for th in polls:
                    th.join()
        finally:
            done.set()
            watcher.join()
        with psycopg.connect(ADMIN, autocommit=True) as c:
            after = c.execute("SELECT count(*) FROM pg_stat_activity WHERE datname=%s AND backend_type='client backend'", (name,)).fetchone()[0]
        check("all 72 polls of three bursts of 24 were answered", answers.count(200) == 72,
              "answers %s" % collections.Counter(answers))
        check("no more than PG_MAX_CONNS (3), and one for the request that is writing, were open at once (at most %d seen)"
              % peak[0], 0 < peak[0] <= 4)
        check("and no more than that are kept once the bursts are over (%d)" % after, after <= 4)

        print("\nSRV-2. Another container's write stands still for 8 s, and phones go on asking")
        sup = srv.login("u-sup")
        peak[0], done, answers = 0, threading.Event(), []
        watcher = threading.Thread(target=watch)
        watcher.start()
        asked = []

        def ask(i):
            tok = toks[i % len(toks)]
            t0 = time.perf_counter()
            if i % 3 == 0:
                st = srv.push(sup, [rec("buses", "b-srv2-%d" % i, {"regNo": "RJ14 S %d" % i}, int(time.time() * 1000))])[0]
            else:
                st = srv.req("GET", "/pull?since=%d" % cursors[tok], token=tok, timeout=40)[0]
            answers.append((st, time.perf_counter() - t0))
        try:
            with psycopg.connect(url, autocommit=False) as other:
                other.execute("SELECT pg_advisory_xact_lock(%d)" % S._REV_LOCK)
                for i in range(40):                 # one every 0.2 s: the last asks as the write ends
                    asked.append(threading.Thread(target=ask, args=(i,)))
                    asked[-1].start()
                    time.sleep(0.2)
                other.rollback()
            for th in asked:
                th.join()
        finally:
            done.set()
            watcher.join()
        check("all forty are answered once it ends (%s, the longest after %.1f s)"
              % (dict(collections.Counter(a for a, _ in answers)), max(w for _, w in answers)),
              [a for a, _ in answers].count(200) == 40)
        # the other container's own is one of those seen
        check("and this container held no more than its bound meanwhile (%d)" % (peak[0] - 1), peak[0] - 1 <= 4)

        slow = []
        for _ in range(6):                          # more photos on their way than PG_MAX_CONNS
            sk = socket.create_connection(("127.0.0.1", int(srv.base.rsplit(":", 1)[1])))
            sk.sendall(("POST /upload HTTP/1.0\r\nAuthorization: Bearer %s\r\nContent-Type: application/json\r\n"
                        "Content-Length: 400000\r\n\r\n{\"data\":\"data:image/jpeg;base64," % sup).encode() + b"A" * 4000)
            slow.append(sk)
        time.sleep(1.0)
        t0 = time.perf_counter()
        st = srv.req("GET", "/pull?since=%d" % cursors[toks[0]], token=toks[0])[0]
        took = time.perf_counter() - t0
        for sk in slow:
            sk.close()
        check("with six photos half sent, somebody's poll is answered at once (%.2f s)" % took, st == 200 and took < 1.0)
    finally:
        srv.stop()

    print("\nThe change log. What it cannot write costs nobody their save")
    name, url = scratch_db("log")
    Server(url).stop()                              # every table but the log's, as the database is the day this goes live
    with psycopg.connect(url, autocommit=True) as c:
        c.execute("DROP TABLE changelog")
    three = []
    ths = [threading.Thread(target=lambda: three.append(Server(url))) for _ in range(3)]
    for t in ths:
        t.start()
    for t in ths:
        t.join()
    with psycopg.connect(url, autocommit=True) as c:
        made = c.execute("SELECT count(*) FROM pg_indexes WHERE tablename='changelog'").fetchone()[0]
    check("three containers that start at once on a database without the log's table all serve, and it is made",
          len(three) == 3 and made == 3 and all(x.req("GET", "/health")[0] == 200 for x in three), "%d indexes" % made)
    # On Supabase every table is served to whoever holds the project's public key, unless it has row level security: the
    # role below stands for that key's.
    with psycopg.connect(url, autocommit=True) as c:
        web = "gs_web_%d" % os.getpid()
        tables = [r[0] for r in c.execute("SELECT relname FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind='r'")]
        c.execute("CREATE ROLE %s" % web)
        try:
            c.execute("INSERT INTO changelog(id, at, store) VALUES ('cl-seen', 1, 'fuel')")
            c.execute("INSERT INTO bt_pings(reg, at, lat, lng) VALUES ('PGWEB1', 1, 26.9, 75.8)")
            c.execute("GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO %s" % web)
            count = lambda: {t: c.execute("SELECT count(*) FROM %s" % t).fetchone()[0] for t in tables}
            there = count()
            c.execute("SET ROLE %s" % web)
            seen = {t: n for t, n in count().items() if n}
            changed = c.execute("UPDATE bt_pings SET lat=0").rowcount + c.execute("DELETE FROM users").rowcount
            try:
                c.execute("INSERT INTO bt_pings(reg, at, lat, lng) VALUES ('PGWEB1', 2, 0, 0)")
                changed += 1
            except psycopg.errors.InsufficientPrivilege:
                pass
            c.execute("RESET ROLE")
        finally:
            c.execute("RESET ROLE")
            c.execute("DROP OWNED BY %s" % web)
            c.execute("DROP ROLE %s" % web)
            c.execute("DELETE FROM changelog WHERE id = 'cl-seen'")
            c.execute("DELETE FROM bt_pings WHERE reg = 'PGWEB1'")
    check("a database login that is not the server's own reads and changes nothing in any of the server's %d tables, even "
          "where it was given every right to them" % len(tables),
          len(tables) >= 18 and there["changelog"] == 1 and there["users"] > 1 and there["bt_pings"] == 1 and not seen
          and not changed, "%d tables; seen %s; changed %d" % (len(tables), seen, changed))
    for x in three[1:]:
        x.stop()
    srv = three[0]
    try:
        own, sup = srv.login("u-owner"), srv.login("u-sup")
        now = int(time.time() * 1000)
        fill = lambda litres, n: rec("fuel", "f-log-1", {"busId": "b-log-1", "litres": litres, "at": now}, now + n)
        one_line = lambda: srv.req("GET", "/changelog?store=fuel&id=f-log-1", token=own)[1].get("rows")
        srv.push(sup, [fill(300, 0)])
        srv.push(sup, [fill(310, 10)])
        got = one_line()
        check("a fill and its correction are two lines, newest first, with who and what", len(got) == 2
              and got[0]["fields"] == {"litres": [300, 310]} and got[0]["by"] == "u-sup" and got[0]["byName"]
              and got[0]["about"].get("busId") == "b-log-1", str(got)[:400])
        with psycopg.connect(url, autocommit=True) as c:
            c.execute("ALTER TABLE changelog ADD CONSTRAINT no_more CHECK (recid <> 'f-log-2') NOT VALID")
        st, b = srv.push(sup, [rec("fuel", "f-log-%d" % i, {"busId": "b-log-1", "litres": i, "at": now}, now) for i in range(2, 122)])
        check("120 fills, one of them with a line that is refused: every fill is stored", (st, b.get("applied")) == (200, 120)
              and len(stored(url, "fuel", ["f-log-%d" % i for i in range(2, 122)])) == 120, "%s %s" % (st, str(b)[:200]))
        with psycopg.connect(url, autocommit=True) as c:
            c.execute("ALTER TABLE changelog RENAME TO changelog_away")
        st, b = srv.push(sup, [fill(320, 20)])
        made = srv.req("POST", "/auth/users", {"name": "Test Nobody", "role": "mechanic", "pin": "7%03d" % (now % 991)}, token=own)
        with psycopg.connect(url, autocommit=True) as c:
            c.execute("ALTER TABLE changelog_away RENAME TO changelog")
            left = c.execute("SELECT data FROM records WHERE store='fuel' AND id='f-log-1'").fetchone()[0]
        check("with no table for the log at all, a save is stored and answered", (st, b.get("applied")) == (200, 1)
              and json.loads(left)["litres"] == 320, "%s %s" % (st, str(b)[:200]))
        check("...and a login is made", made[0] == 200, str(made)[:200])
        srv.push(sup, [fill(330, 30)])
        got = one_line()
        check("and the next change is in the log again", got[0]["fields"] == {"litres": [320, 330]} and len(got) == 3, str(got)[:300])
    finally:
        srv.stop()

    print("\nR6a. A part's count goes by its stock lines, through two containers at once (test_stock_lines.py has the table)")
    name, url = scratch_db("lines")
    a, b = Server(url), Server(url)
    try:
        sup, one = a.login("u-sup"), a.login("u-store")
        t0 = int(time.time() * 1000) - 3600000

        def took(n, qty, minute, what="out", pid="p-belt", **more):
            """What a phone sends of one stock line: the line, and the part with the count it shows itself."""
            at = t0 + minute * 60000
            line = dict({"partId": pid, "type": what, "qty": n, "jobId": None, "by": "x", "at": at}, **more)
            return [dict(rec("ledger", "l-%s-%d" % (pid, minute), line, at), lines=1),
                    dict(rec("parts", pid, {"name": "Belt", "qty": qty}, at), lines=1)]

        def book(pid="p-belt"):
            with psycopg.connect(url) as c:
                part = json.loads(c.execute("SELECT data FROM records WHERE store='parts' AND id=%s", (pid,)).fetchone()[0])
                moves = sorted([json.loads(r[0]) for r in c.execute("SELECT data FROM records WHERE store='stockmoves'").fetchall()],
                               key=lambda m: -m["was"])
                log = c.execute("SELECT byid FROM changelog WHERE store='parts' AND recid=%s AND action='edit'", (pid,)).fetchall()
            return part["qty"], [(m["was"], m["now"], m["justified"]) for m in moves if m["partId"] == pid], sorted(x[0] for x in log)
        assert a.push(sup, [rec("parts", "p-belt", {"name": "Belt", "qty": 10}, t0)])[0] == 200
        out = {}
        going = [threading.Thread(target=lambda k=k, srv=srv, tok=tok, m=m: out.update({k: srv.push(tok, took(2, 8, m))}))
                 for k, srv, tok, m in (("A", a, one, 1), ("B", b, sup, 2))]
        for th in going:
            th.start()
        for th in going:
            th.join()
        check("two phones each take 2 of 10 and both send 8, at the same moment: 6 are left, and both moves are explained and logged",
              all(v[0] == 200 and not v[1]["refused"] for v in out.values())
              and book() == (6, [(10, 8, True), (8, 6, True)], ["u-store", "u-sup"]), "%s %s" % (out, book()))
        again = b.push(one, took(2, 8, 1))
        check("the first request again, through the other container: taken, and nothing moves", again[0] == 200 and again[1]["applied"] == 2
              and book() == (6, [(10, 8, True), (8, 6, True)], ["u-store", "u-sup"]), "%s %s" % (again, book()))
        counted = b.push(sup, took(1, 9, 0, counted=9))
        check("a shelf count of 9 from before both, arriving last: 5", counted[0] == 200 and not counted[1]["refused"]
              and book()[0] == 5 and book()[1][-1] == (6, 5, True), "%s %s" % (counted, book()))
        alone = a.push(one, took(3, 0, 5)[:1])
        check("a stock line without its part moves it all the same", alone[0] == 200 and book()[0] == 2, "%s %s" % (alone, book()))

        def hose():
            with psycopg.connect(url) as c:
                part = json.loads(c.execute("SELECT data FROM records WHERE store='parts' AND id='p-hose'").fetchone()[0])
            return part["qty"], part["unitCost"]
        assert a.push(sup, [rec("parts", "p-hose", {"name": "Hose", "qty": 10, "unitCost": 100}, t0)])[0] == 200
        out = {}
        going = [threading.Thread(target=lambda k=k, srv=srv, tok=tok, r=r: out.update({k: srv.push(tok, r)}))
                 for k, srv, tok, r in (("A", a, one, took(10, 20, 11, "in", "p-hose", rate=200)), ("B", b, sup, took(20, 30, 12, "in", "p-hose", rate=250)))]
        for th in going:
            th.start()
        for th in going:
            th.join()
        check("two phones each book a delivery of one part, at the same moment: both are on the shelf, and both prices in what one costs",
              all(v[0] == 200 and not v[1]["refused"] for v in out.values()) and hose() == (40, 200), "%s %s" % (out, hose()))
        at = int(time.time() * 1000)
        old = b.push(sup, [rec("audits", "au-1", {"at": at, "by": "x", "lines": [{"partId": "p-hose", "system": 40, "counted": 37, "variance": -3}]}, at),
                           rec("parts", "p-hose", {"name": "Hose", "qty": 37, "unitCost": 200}, at + 1),
                           rec("ledger", "l-old", {"partId": "p-hose", "type": "out", "qty": 3, "jobId": None, "by": "x", "at": at + 2}, at + 2)])
        late = a.push(one, took(2, 38, 15, pid="p-hose")[:1])
        check("a phone from before the lines counts 37, and two taken before that arrive after it: 37", old[0] == late[0] == 200
              and not old[1]["refused"] and not late[1]["refused"] and hose() == (37, 200), "%s %s %s" % (old, late, hose()))

        print("\nThe last stop of a route taken off and another added, through two containers at once (test_route_stops.py has the table)")
        boss = b.login("u-owner")
        first, new = {"id": "st-a", "name": "Gate"}, {"id": "st-b", "name": "Yard"}
        base = {"busId": "b-1", "name": "R"}
        assert a.push(sup, [rec("routes", "rt-1", dict(base, stops=[first]), t0)])[0] == 200
        out, sent = {}, {"off": (a, sup, dict(base, stops=[], _deleted=True, stopsRemoved=[{"id": "st-a", "removedAt": t0 + 1000, "removedBy": "x"}]), t0 + 1000),
                         "on": (b, boss, dict(base, stops=[first, new]), t0 + 2000)}
        going = [threading.Thread(target=lambda k=k, v=v: out.update({k: v[0].push(v[1], [rec("routes", "rt-1", v[2], v[3])])})) for k, v in sent.items()]
        for th in going:
            th.start()
        for th in going:
            th.join()
        with psycopg.connect(url) as c:
            r = json.loads(c.execute("SELECT data FROM records WHERE store='routes' AND id='rt-1'").fetchone()[0])
        check("the route goes on with the new stop alone, and the server knows who took the other off",
              all(v[0] == 200 and not v[1]["refused"] for v in out.values()) and not r.get("_deleted")
              and [s["id"] for s in r["stops"]] == ["st-b"] and [(m["id"], m["removedBy"]) for m in r["stopsRemoved"]] == [("st-a", "u-sup")],
              "%s %s" % (out, r))
    finally:
        a.stop()
        b.stop()

    print("\nA container that goes silent in the middle of a write is ended by Postgres, and the others go on")
    name, url = scratch_db("silent")
    Server(url).stop()                              # the tables
    was = S._WRITER_SILENT_MS
    S._WRITER_SILENT_MS = 700                       # a minute, in production
    try:
        stopped, going = S._PgConn(url), S._PgConn(url)
        S._base_rev(stopped)
        stopped.execute("INSERT INTO records(store,id,data,updatedAt,rev) VALUES('buses','b-half','{}',1,1)")
        t0 = time.perf_counter()
        S._base_rev(going)
        waited = time.perf_counter() - t0
        n = going.execute("SELECT COUNT(*) FROM records WHERE id='b-half'").fetchone()[0]
        going.commit()
        check("the next writer has the lock after %.1f s, and what the silent one had written is not there" % waited,
              0.4 < waited < 4.0 and n == 0, "%d row(s)" % n)
        try:
            stopped.execute("INSERT INTO records(store,id,data,updatedAt,rev) VALUES('buses','b-half2','{}',1,2)")
            stopped.commit()
            said = None
        except Exception as e:
            said = e
        check("and it is told, if it ever goes on, that its transaction is gone", said is not None)
        S._WRITER_SILENT_MS = 60000
        S._base_rev(stopped)
        stopped.commit()
        left = stopped.execute("SHOW idle_in_transaction_session_timeout").fetchone()[0]
        stopped.commit()
        check("the limit ends with the transaction it was set for (%s)" % left, left == "0")
        for pg in (stopped, going):
            pg.release()
            for cn in pg._spare:
                cn.close()
    finally:
        S._WRITER_SILENT_MS = was
finally:
    drop_dbs()

print("\nRESULT: " + ("ALL PASS" if not FAILS else "%d FAILED -> %s" % (len(FAILS), FAILS)))
sys.exit(1 if FAILS else 0)
