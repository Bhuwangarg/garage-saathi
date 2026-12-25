#!/usr/bin/env python3
"""Asking the challan service about a bus costs a credit: the owner alone asks, and one credit answers for a day.

docs/v2/plan/saathi-next-follow-up-ui.md section 4. GET /challans?rc_no=<number>[&again=<fetchedAt the person was shown>],
as the app at the root, the older v2 app and Saathi Next ask it, against a stand-in service on this machine that counts
its calls. Nothing is asked of the real one.

What must hold (each was broken once, alone, and seen red):
  - nobody but the owner makes the service be asked, and who may read the results is as it was;
  - within 24 hours the stored result is the answer, marked `held`, and nothing is asked; the owner who was shown that very
    result and asks again pays again;
  - an outage is passed on and leaves the last result where it is;
  - two presses at once, on one server or on two, cost one credit; so do two presses of somebody whose answer was lost;
  - a check that failed, or a server that died in the middle, keeps nobody from the next one.

    /usr/bin/python3 test_challan_check.py
"""
import json
import os
import secrets
import socket
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

os.environ["DB_PATH"] = tempfile.mktemp(suffix=".db")
for _k in ("DATABASE_URL", "TURSO_URL", "TURSO_DATABASE_URL", "ENABLE_DEMO_SEED", "ALLOWED_ORIGIN", "http_proxy", "HTTP_PROXY"):
    os.environ.pop(_k, None)
os.environ["ECHALLAN_API_KEY"] = secrets.token_hex(8)
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

HOUR = 3600000
FAILS = []


def check(label, cond, detail=""):
    print("  %s  %s" % ("ok " if cond else "FAIL", label))
    if not cond:
        if detail != "":
            print("        " + str(detail)[:700])
        FAILS.append(label)


class Service(BaseHTTPRequestHandler):
    """The stand-in: `calls` is what it was asked, `how` what it does next."""
    calls, how, pending, let = [], "ok", 1, threading.Event()

    def log_message(self, *a):
        pass

    def do_GET(self):
        S1 = Service
        S1.calls.append(urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query).get("rc_no", [""])[0])
        if S1.how == "slow":
            S1.let.wait(20)
        code = S1.how if isinstance(S1.how, int) else 200
        rows = [{"challan_no": "CH%d" % i, "challan_status": "Pending", "fine_amount": 500} for i in range(S1.pending)]
        body = {"provider_unavailable": True} if S1.how == "down" else {
            "challans": rows, "pending_count": S1.pending, "_billing": {"cost": 1, "remaining_credits": 100 - len(S1.calls)}}
        text = json.dumps(body).encode()
        self.send_response(code)
        self.send_header("Content-Length", str(len(text)))
        self.end_headers()
        self.wfile.write(text)


def serve(handler):
    srv = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    srv.daemon_threads = True
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv.server_address[1]


os.environ["ECHALLAN_BASE"] = "http://127.0.0.1:%d" % serve(Service)
import sync_server as S  # noqa: E402

S.CHALLAN_WAIT_SEC = 0.05
LATER = [0]
_clock = S.now_ms
S.now_ms = lambda: _clock() + LATER[0]
S.db().close()
S.bootstrap()
PORT = serve(S.Handler)
TOKENS = {}
for role in ("owner", "supervisor", "crewmanager", "office", "store", "mechanic", "driver", "conductor"):
    salt = secrets.token_hex(8)
    c = S.db()
    c.execute("INSERT INTO users(id,name,role,salt,pin_hash) VALUES(?,?,?,?,?)", ("t-" + role, "Test " + role, role, salt, "x"))
    c.commit()
    c.close()
    TOKENS[role] = S._make_token("t-" + role, salt)


def get(path, role="owner", timeout=10):
    req = urllib.request.Request("http://127.0.0.1:%d%s" % (PORT, path))
    if role:
        req.add_header("Authorization", "Bearer " + TOKENS[role])
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, json.loads(r.read()), r.headers
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"{}"), e.headers
    except OSError as e:                        # a check that waits for ever is red, and the rest is still looked at
        return 0, {"error": "no answer: %s" % e}, {}


def ask(rc, again=None, role="owner", **kw):
    """(status, body, how many times the service was asked for it)"""
    n = len(Service.calls)
    st, body, _ = get("/challans?rc_no=%s%s" % (urllib.parse.quote(rc), "" if again is None else "&again=%s" % again), role, **kw)
    return st, body, len(Service.calls) - n


def kept(rc):
    c = S.db()
    try:
        return S._store_row(c, "challans", rc)
    finally:
        c.close()


BUS = "MP44ZD0471"

print("Who may ask")
for role in TOKENS:
    if role != "owner":
        st, body, n = ask(BUS, role=role)
        check("%s: refused in words, and the service is not asked" % role, (st, body.get("error"), n)
              == (403, "only the owner can check challans", 0), (st, body, n))
st, body, n = ask(BUS, role=None)
check("nobody signed in: 401, not asked", (st, n) == (401, 0), (st, n))
st, first, n = ask("mp-44 zd 471")
check("the owner: asked once, under the number as the registry has it", (st, n, Service.calls) == (200, 1, [BUS])
      and first["pendingCount"] == 1 and first["pendingFine"] == 500 and "held" not in first, (st, first, Service.calls))
check("...and the result is kept", {k: v for k, v in (kept(BUS) or {}).items()} == first, kept(BUS))
got = [r["data"] for r in S.pull(0, actor={"id": "t-supervisor", "role": "supervisor"})["records"] if r["store"] == "challans"]
check("...for the supervisor too, who reads it as before", got == [first], got)

print("\nWithin 24 hours")
Service.pending = 2
for what, again in (("no word of what was shown, as the older apps ask", None), ("another result than this one", first["fetchedAt"] - 1),
                    ("words", "now")):
    st, body, n = ask(BUS, again)
    check("%s: the result that is here, said to be held, and nothing asked" % what, (st, n) == (200, 0)
          and body == dict(first, held=True), (st, n, body))
st, body, n = ask("MP 44 ZD 0471")
check("the number written another way is the same bus", n == 0 and body.get("held") is True, (n, body))
LATER[0] = 1000
st, second, n = ask(BUS, first["fetchedAt"])
check("shown this very result and asked again: asked again", (st, n) == (200, 1) and second["pendingCount"] == 2
      and "held" not in second and kept(BUS) == second, (st, n, second))
LATER[0] += 24 * HOUR - 60000
st, body, n = ask(BUS)
check("a minute before the day is over: held", n == 0 and body == dict(second, held=True), (n, body))
LATER[0] += 120000
Service.pending = 3
st, third, n = ask(BUS)
check("a minute after: asked", (st, n) == (200, 1) and third["pendingCount"] == 3 and kept(BUS) == third, (st, n, third))

print("\nWhen the service does not answer")
LATER[0] += 25 * HOUR
Service.how = "down"
st, body, n = ask(BUS, third["fetchedAt"])
check("an outage is passed on as one", (st, n) == (200, 1) and body["providerUnavailable"] is True and "held" not in body, (st, n, body))
check("...and the last result stays where it is", kept(BUS) == third, kept(BUS))
for code, want in ((402, 402), (403, 502), (500, 502)):
    Service.how = code
    st, body, n = ask(BUS, third["fetchedAt"])
    check("the service says %d: %d with a word of it, and the last result stays" % (code, want), (st, n) == (want, 1) and body.get("error")
          and kept(BUS) == third, (st, n, body))
Service.how = "ok"
st, fourth, n = ask(BUS, third["fetchedAt"])
check("the next press is not held up by the ones that failed", (st, n) == (200, 1) and kept(BUS) == fourth, (st, n, fourth))
OLD = "MP09AA0001"
c = S.db()
S._upsert_record(c, "challans", OLD, {"rc": OLD, "updatedAt": S.now_ms(), "fetchedAt": S.now_ms(), "providerUnavailable": True, "challans": []},
                 S.now_ms(), S._base_rev(c))
c.commit()
c.close()
st, body, n = ask(OLD)
check("an outage stored before this is no result: asked", (st, n) == (200, 1) and body["providerUnavailable"] is False, (st, n, body))
check("no number: 400", ask(" - ")[0::2] == (400, 0), "")

print("\nTwo at once")


def at_once(*presses):
    out = [None] * len(presses)

    def one(i, a):
        out[i] = ask(*a)
    ts = [threading.Thread(target=one, args=(i, a)) for i, a in enumerate(presses)]
    for t in ts:
        t.start()
    return ts, out


def until(cond, sec=10):
    end = time.time() + sec
    while not cond() and time.time() < end:
        time.sleep(0.01)
    return cond()


NEW = "MP09AA0002"
Service.how, Service.let = "slow", threading.Event()
n0 = len(Service.calls)
ts, out = at_once((NEW,), (NEW,), (NEW,))
until(lambda: len(Service.calls) > n0)
t0 = time.time()
r = S.push([{"store": "vendors", "id": "v-1", "data": {"id": "v-1", "name": "Test Supplier", "updatedAt": S.now_ms()}, "updatedAt": S.now_ms()}],
           {"id": "t-owner", "role": "owner"})
check("while the service is asked, everybody else's saves go on", r["applied"] == 1 and time.time() - t0 < 3, time.time() - t0)
time.sleep(0.4)
Service.let.set()
for t in ts:
    t.join(20)
check("three presses for one bus: asked once, and all three have the answer", len(Service.calls) - n0 == 1 and all(o and o[0] == 200 for o in out)
      and len({o[1]["fetchedAt"] for o in out}) == 1 and sorted(o[1].get("held", False) for o in out) == [False, True, True], out)
Service.how = "slow"
Service.let = threading.Event()
n0 = len(Service.calls)
two = ("MP09AA0003", "MP09AA0004")
ts, out = at_once(*[(b,) for b in two])
check("two buses: neither waits for the other", until(lambda: len(Service.calls) - n0 == 2, 5), Service.calls[n0:])
Service.let.set()
for t in ts:
    t.join(20)
Service.how = "ok"


def sys_rows(like="challancheck:%"):
    c = S.db()
    try:
        return c.execute("SELECT k,v FROM sys WHERE k LIKE ?", (like,)).fetchall()
    finally:
        c.close()


check("no lock is left behind", sys_rows() == [], sys_rows())
THERE = "MP09AA0005"
theirs_lock = S._challan_lock(THERE)            # as another server takes it: nothing of this one knows of it
ts, out = at_once((THERE,))
S._challan_unlock(THERE, "of a check whose time was up")        # it comes back late and ends its own lock, not this one
time.sleep(0.5)
theirs = dict(fourth, rc=THERE, fetchedAt=S.now_ms(), updatedAt=S.now_ms(), pendingCount=7)
check("another server is asking about this bus: the press waits for it", out == [None], out)
S.store_challan_snapshot(theirs)
S._challan_unlock(THERE, theirs_lock)
ts[0].join(20)
check("...and has the answer that one paid for", out[0] == (200, dict(theirs, held=True), 0), out)
# The other one ends between this server's try for the lock and its look at whose it is.
JUST = "MP09AA0008"
theirs_lock, real_db = S._challan_lock(JUST), S.db


class Ends:
    """The connection, on which the other server ends its check as soon as this one has tried."""
    def __init__(self, c):
        self.c = c

    def __getattr__(self, name):
        return getattr(self.c, name)

    def commit(self):
        self.c.commit()
        self.c.execute("DELETE FROM sys WHERE v=?", (theirs_lock,))
        self.c.commit()


S.db = lambda: Ends(real_db())
got = S._challan_lock(JUST)
S.db = real_db
check("another check that ends just now: this one tries again, and has the lock then", got is None and S._challan_lock(JUST), got)
c = S.db()
c.execute("DELETE FROM sys WHERE k LIKE ?", ("challancheck:%",))
c.commit()
c.close()
DEAD = "MP09AA0006"
LATER[0] -= S.CHALLAN_LOCK_TTL_MS + 1
S._challan_lock(DEAD)
LATER[0] += S.CHALLAN_LOCK_TTL_MS + 1
t0 = time.time()
st, body, n = ask(DEAD)
check("a server that died while asking keeps nobody from the next check", (st, n) == (200, 1) and time.time() - t0 < 3 and sys_rows() == [],
      (st, n, time.time() - t0, sys_rows()))

print("\nA lost answer")
LOST = "MP09AA0007"
st, shown, n = ask(LOST)
LATER[0] += 30 * HOUR
Service.how, Service.let, Service.pending = "slow", threading.Event(), 5
n0 = len(Service.calls)
s = socket.create_connection(("127.0.0.1", PORT))
s.sendall(("GET /challans?rc_no=%s&again=%s HTTP/1.1\r\nHost: x\r\nAuthorization: Bearer %s\r\n\r\n" % (LOST, shown["fetchedAt"], TOKENS["owner"])).encode())
until(lambda: len(Service.calls) > n0)
s.close()                                       # the phone gave up
Service.let.set()
until(lambda: (kept(LOST) or {}).get("pendingCount") == 5)
Service.how = "ok"
st, body, n = ask(LOST, shown["fetchedAt"])
check("pressed again with what was shown the first time: the answer it paid for, and nothing asked", (st, n) == (200, 0)
      and body.get("held") is True and body["pendingCount"] == 5, (st, n, body))

print("\nThe new app's way of asking")
st, body, h = get("/v2/data/challans?rc_no=" + LOST)
check("the same answer, kept by nobody", st == 200 and body.get("held") is True and h.get("Cache-Control") == "no-store", (st, h.items()))
S.ECHALLAN_API_KEY = ""
check("not set up on this server: 501 for the owner, 403 for the others", (get("/challans?rc_no=" + BUS)[0], get("/challans?rc_no=" + BUS, "supervisor")[0])
      == (501, 403), "")

print("\n%s" % ("FAILED: %d" % len(FAILS) if FAILS else "ok, challan check"))
sys.stdout.flush()
os._exit(1 if FAILS else 0)
