#!/usr/bin/env python3
"""A request whose handler raises still gets an answer, and leaves nothing half-written behind.

The server-bugs report of 17 Dec:

  C3  Fourteen malformed inputs made a handler raise, and the server closed the socket with no HTTP
      answer at all. The phone sees a network error, keeps the batch and sends it again, so one bad
      record in an outbox blocks every later push from that device, and nobody is told why.
  S3  On Postgres the push that raised left its transaction open for the next request to commit: a
      storekeeper's stock count changed with no stock-move row. test_pg_live.py makes that happen on
      Postgres; here the same push is run on SQLite.

What must hold: every request gets an HTTP answer. One that raised is answered 500 with JSON the
client can read, {"ok": false, "error": ...}, after whatever it left open is rolled back. The log
says which route failed and with what kind of error, but not the error's own text, which can quote
the request (a PIN, a token, a phone number).

And a malformed input is the caller's mistake, so it is told so rather than answered 500, which a
phone takes as "try again": a request that cannot be read is answered 400 with the reason, and
inside a /push batch the one record that cannot be read is refused by name while the rest of the
batch lands. A body cut off on the way is one of those (M5); it used to be read as an empty push.

Runs a real server on loopback against a throwaway SQLite file, on a port the OS picks.

    /usr/bin/python3 test_request_boundary.py
"""
import contextlib
import io
import json
import os
import socket
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request
import uuid

os.environ["DB_PATH"] = tempfile.mktemp(suffix=".db")
os.environ["UPLOADS_DIR"] = tempfile.mkdtemp(prefix="gs-boundary-up-")
os.environ.pop("ENABLE_DEMO_SEED", None)
for _k in ("DATABASE_URL", "TURSO_URL", "TURSO_DATABASE_URL"):
    os.environ.pop(_k, None)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import sync_server as S  # noqa: E402

FAILS = []
BASE = ""                          # set once the server is listening


def check(label, cond, detail=""):
    print("  %s  %s" % ("ok " if cond else "FAIL", label))
    if not cond:
        if detail:
            print("        " + detail)
        FAILS.append(label)


def req(method, path, body=None, token=None, raw=None):
    """(status, JSON body or raw bytes). (None, why) when the server closed the socket with no answer."""
    h = {"Content-Type": "application/json"}
    if token:
        h["Authorization"] = "Bearer " + token
    data = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
    r = urllib.request.Request(BASE + path, data=data, method=method, headers=h)
    try:
        with urllib.request.urlopen(r, timeout=20) as resp:
            status, payload = resp.status, resp.read()
    except urllib.error.HTTPError as e:
        status, payload = e.code, e.read()
    except Exception as e:
        return None, repr(e)
    try:
        return status, json.loads(payload)
    except ValueError:
        return status, payload


def rec(store, rid, data, upd):
    return {"store": store, "id": rid, "data": dict(data, id=rid), "updatedAt": upd}


def push(token, recs):
    return req("POST", "/push", {"deviceId": "dev-boundary", "records": recs}, token=token)


def stored(store, rid):
    c = S.db()
    row = c.execute("SELECT data FROM records WHERE store=? AND id=?", (store, rid)).fetchone()
    c.close()
    return json.loads(row[0]) if row else None


def count(store):
    c = S.db()
    n = c.execute("SELECT COUNT(*) FROM records WHERE store=?", (store,)).fetchone()[0]
    c.close()
    return n


def readable_500(body):
    return isinstance(body, dict) and body.get("ok") is False and isinstance(body.get("error"), str) \
        and bool(body["error"])


class _Tee(io.TextIOBase):
    def __init__(self, real, buf):
        self.real, self.buf = real, buf

    def write(self, s):
        self.buf.write(s)
        return self.real.write(s)

    def flush(self):
        self.real.flush()


@contextlib.contextmanager
def server_log():
    """Everything printed to stdout or stderr inside the block, the server's threads included."""
    buf = io.StringIO()
    out, err = sys.stdout, sys.stderr
    sys.stdout, sys.stderr = _Tee(out, buf), _Tee(err, buf)
    try:
        yield buf
        time.sleep(0.2)            # a handler thread may still be writing its last line
    finally:
        sys.stdout, sys.stderr = out, err


def main():
    global BASE
    from http.server import ThreadingHTTPServer
    S.bootstrap()
    srv = ThreadingHTTPServer(("127.0.0.1", 0), S.Handler)
    BASE = "http://127.0.0.1:%d" % srv.server_address[1]
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    time.sleep(0.3)
    # Logins with PINs made up for this run, so no PIN is written in this file.
    pins = {"owner": S.random_pin(), "store": S.random_pin()}
    owner = S.create_user("Boundary Owner", "owner", pins["owner"])
    store = S.create_user("Boundary Store", "store", pins["store"])
    OWNER = S.do_login(owner["id"], pins["owner"])["token"]
    STORE = S.do_login(store["id"], pins["store"])["token"]
    now = S.now_ms()

    print("C3. Each input the report found answered with a closed socket now gets an HTTP answer")
    cases = [
        ("GET /pull?since=abc", lambda: req("GET", "/pull?since=abc", token=OWNER)),
        ("GET /v2/data/pull?since=1.5", lambda: req("GET", "/v2/data/pull?since=1.5", token=OWNER)),
        ("GET /pull?since=NaN (a corrupted cursor)", lambda: req("GET", "/pull?since=NaN", token=OWNER)),
        ("GET /pull?since=2**70", lambda: req("GET", "/pull?since=%d" % 2 ** 70, token=OWNER)),
        ("POST /push, a JSON array for a body", lambda: req("POST", "/push", raw=b"[]", token=OWNER)),
        ('POST /push, records: ["x"]', lambda: push(OWNER, ["x"])),
        ('POST /push, updatedAt "abc"', lambda: push(OWNER, [rec("buses", "b1", {}, "abc")])),
        ('POST /push, updatedAt "2026-12-17"', lambda: push(OWNER, [rec("buses", "b1", {}, "2026-12-17")])),
        ("POST /push, updatedAt 1e400", lambda: req("POST", "/push", token=OWNER, raw=(
            b'{"records":[{"store":"buses","id":"b1","data":{"id":"b1"},"updatedAt":1e400}]}'))),
        ("POST /push, updatedAt -1e30", lambda: push(OWNER, [rec("buses", "b2", {}, -10 ** 30)])),
        ("POST /auth/login, userId 123", lambda: req("POST", "/auth/login", {"userId": 123, "pin": S.random_pin()})),
        ('POST /auth/login, userId "a\\u0000"', lambda: req("POST", "/auth/login",
                                                           {"userId": "a\u0000", "pin": S.random_pin()})),
        ("POST /auth/setpin, userId {}", lambda: req("POST", "/auth/setpin",
                                                    {"userId": {"x": 1}, "pin": S.random_pin()}, token=OWNER)),
        ("POST /upload, data 123", lambda: req("POST", "/upload", {"data": 123}, token=OWNER)),
    ]
    for name, send in cases:
        st, body = send()
        check("%s: answered %s" % (name, st if st else "nothing, the socket was closed"), st is not None,
              "got %s" % (body,))
        if st is not None and st >= 500:
            check("  ...and the 500 is JSON the client can read", readable_500(body), "body %r" % (body,))
    st, _ = req("GET", "/health")
    check("the server still answers afterwards", st == 200)

    print("\nC3, the other half: a malformed input is told so, and a bad record is refused on its own")
    # The 500s above are an answer, but the wrong one: the phone resends a batch after any 5xx, so a
    # record the server cannot read would block that device's outbox for ever. Malformed is a 4xx, and
    # inside a batch it is one named refusal while the rest of the batch lands.
    told = [
        ("GET /pull?since=abc", 400, lambda: req("GET", "/pull?since=abc", token=OWNER)),
        ("GET /v2/data/pull?since=1.5", 400, lambda: req("GET", "/v2/data/pull?since=1.5", token=OWNER)),
        ("GET /pull?since=NaN", 400, lambda: req("GET", "/pull?since=NaN", token=OWNER)),
        ("GET /pull?since=-1", 400, lambda: req("GET", "/pull?since=-1", token=OWNER)),
        ("GET /pull?since=2**70", 400, lambda: req("GET", "/pull?since=%d" % 2 ** 70, token=OWNER)),
        ("POST /push, a JSON array for a body", 400, lambda: req("POST", "/push", raw=b"[]", token=OWNER)),
        ('POST /push, records: "x"', 400, lambda: req("POST", "/push", {"records": "x"}, token=OWNER)),
        ('POST /push, records: ["x"]', 400, lambda: push(OWNER, ["x"])),
        ("POST /push, a body cut off half-way (M5)", 400, lambda: req("POST", "/push", token=OWNER, raw=(
            b'{"records":[{"store":"buses","id":"b1","data":{"id":"b1"'))),
        ("POST /auth/login, userId 123", 400, lambda: req("POST", "/auth/login",
                                                          {"userId": 123, "pin": S.random_pin()})),
        ('POST /auth/login, userId "a\\u0000"', 400, lambda: req("POST", "/auth/login",
                                                                 {"userId": "a\u0000", "pin": S.random_pin()})),
        ("POST /auth/login, a body that is not JSON", 400, lambda: req("POST", "/auth/login", raw=b"userId=u-1")),
        ("POST /auth/setpin, userId {}", 400, lambda: req("POST", "/auth/setpin",
                                                         {"userId": {"x": 1}, "pin": S.random_pin()}, token=OWNER)),
        ("POST /auth/setpin for oneself, old {}", 403, lambda: req("POST", "/auth/setpin",
                                                                  {"old": {"x": 1}, "pin": S.random_pin()}, token=STORE)),
        ("POST /auth/setpin for oneself, old null", 400, lambda: req("POST", "/auth/setpin",
                                                                    {"old": None, "pin": S.random_pin()}, token=STORE)),
        ('POST /auth/setpin for oneself, old "\\ud83d\\u0000"', 403, lambda: req(
            "POST", "/auth/setpin", raw=json.dumps({"old": "\ud83d\u0000", "pin": S.random_pin()}).encode(), token=STORE)),
        ("POST /upload, data 123", 400, lambda: req("POST", "/upload", {"data": 123}, token=OWNER)),
        ("POST /auth/users/rename, a JSON array for a body", 400,
         lambda: req("POST", "/auth/users/rename", raw=b"[1]", token=OWNER)),
    ]
    for name, want, send in told:
        st, body = send()
        check("%s: answered %s" % (name, st if st else "nothing"), st == want,
              "wanted %s, got %s %r" % (want, st, body))
        check("  ...with an error the client can show", isinstance(body, dict) and isinstance(body.get("error"), str)
              and bool(body["error"]), "body %r" % (body,))
    st, body = req("POST", "/push", token=OWNER, raw=b'{"records":[{"store":"buses","id":"b-cut","data":{"id":"b-cut"}')
    check("a cut-off push applied nothing (it used to answer 200 applied 0 and the phone dropped the batch)",
          stored("buses", "b-cut") is None and not (isinstance(body, dict) and body.get("ok") is True), "%r" % (body,))

    def refused_alone(body, store, rid):
        hits = [r for r in (body or {}).get("refused") or [] if r.get("store") == store and r.get("id") == rid]
        return len(hits) == 1 and isinstance(hits[0].get("reason"), str) and bool(hits[0]["reason"])
    one = [
        ('updatedAt "abc"', rec("buses", "b-abc", {}, "abc")),
        ('updatedAt "2026-12-17"', rec("buses", "b-date", {}, "2026-12-17")),
        ("updatedAt -1e30", rec("buses", "b-neg", {}, -10 ** 30)),
        ("updatedAt true", rec("buses", "b-true", {}, True)),
        ("updatedAt a list", rec("buses", "b-list", {}, [now])),
        ("id 123, a number", {"store": "buses", "id": 123, "data": {"id": 123}, "updatedAt": now}),
        ("no store", {"id": "b-nostore", "data": {"id": "b-nostore"}, "updatedAt": now}),
        ("store 7, a number", {"store": 7, "id": "b-st7", "data": {"id": "b-st7"}, "updatedAt": now}),
        # A list inside the record that is no list: these two raised out of push() (review of 22 Dec, SRV-5).
        ("a job card's crew true", rec("jobcards", "j-crew", {"busId": "b1", "status": "open", "assignees": True}, now)),
        ("a job card's crew 7", rec("jobcards", "j-crew7", {"busId": "b1", "status": "open", "assignees": 7}, now)),
        ("a piece's history 1.5", rec("components", "cp-hist", {"type": "tyre", "state": "store", "history": 1.5}, now)),
    ]
    for name, bad in one:
        good = rec("buses", "b-good-" + uuid.uuid4().hex[:6], {"regNo": "RJ14 G 1"}, now)
        st, body = push(OWNER, [good, bad])
        check("a batch holding one record with %s: answered 200" % name, st == 200, "got %s %r" % (st, body))
        check("  ...the good record landed", stored("buses", good["id"]) is not None)
        check("  ...and the bad one is refused by name, with a reason",
              refused_alone(body, bad.get("store"), bad.get("id")), "refused %r" % ((body or {}).get("refused"),))
        st, body = push(OWNER, [bad])
        check("  ...pushed on its own it is answered 403 with the same refusal, as older clients read it",
              st == 403 and refused_alone(body, bad.get("store"), bad.get("id")), "got %s %r" % (st, body))
    st, body = req("POST", "/push", token=OWNER, raw=(
        b'{"records":[{"store":"buses","id":"b-inf","data":{"id":"b-inf"},"updatedAt":1e400},'
        b'{"store":"buses","id":"b-fine","data":{"id":"b-fine"},"updatedAt":%d}]}' % now))
    check("updatedAt 1e400 (no number at all once read) is refused on its own, and the rest lands",
          st == 200 and refused_alone(body, "buses", "b-inf") and stored("buses", "b-fine") is not None,
          "got %s %r" % (st, body))

    # Stored that way all the same (an import has no guards): whoever reads or writes it afterwards is still answered.
    S.push([rec("jobcards", "j-was", {"busId": "b1", "status": "open", "problem": "Brake", "assignees": True}, now - 9000),
            rec("components", "cp-was", {"type": "tyre", "state": "store", "history": 1.5}, now - 9000)])
    st, body = push(OWNER, [rec("jobcards", "j-was", {"busId": "b1", "status": "open", "problem": "Brakes", "assignees": []}, now),
                            rec("components", "cp-was", {"type": "tyre", "state": "store", "history": [{"id": "h1", "type": "issue", "at": now}]}, now)])
    check("a card and a piece already stored so are put right by the next save of each",
          st == 200 and not (body or {}).get("refused") and (stored("jobcards", "j-was") or {}).get("assignees") == []
          and len((stored("components", "cp-was") or {}).get("history") or []) == 1, "got %s %r" % (st, body))

    print("\nThe boundary itself: a handler that raises, whatever the input")
    mark = "x" + uuid.uuid4().hex             # stands for request text an error message may quote
    real_pull = S.pull

    def broken_pull(*a, **k):
        raise ValueError("cursor out of range near " + mark)
    S.pull = broken_pull
    try:
        with server_log() as log:
            st, body = req("GET", "/pull?since=0", token=OWNER)
    finally:
        S.pull = real_pull
    text = log.getvalue()
    check("answered 500, not a closed socket", st == 500, "got %s %r" % (st, body))
    check('with JSON the client can read: {"ok": false, "error": ...}', readable_500(body), "body %r" % (body,))
    check("the log names the route and the kind of error", "/pull" in text and "ValueError" in text,
          "log was %r" % text[-300:])
    check("but not the error's own text, which can quote the request", mark not in text)

    print("\nA handler that raises after its answer has gone out is not answered twice")
    real_send = S.Handler._send

    def send_then_raise(self, *a, **k):
        real_send(self, *a, **k)
        if "boom" in self.path:
            raise RuntimeError("after the answer")
    S.Handler._send = send_then_raise
    try:
        k = socket.create_connection(("127.0.0.1", srv.server_address[1]), timeout=20)
        k.sendall(b"GET /health?boom=1 HTTP/1.1\r\nHost: x\r\n\r\n")
        got = b""
        try:
            while True:
                chunk = k.recv(65536)
                if not chunk:
                    break
                got += chunk
        except OSError:
            pass
        k.close()
    finally:
        S.Handler._send = real_send
    check("exactly one answer, the one the handler sent", got.count(b"HTTP/1.") == 1 and b" 200 " in got[:20],
          "got %r" % got[:200])

    print("\nS3. A push that raises part-way leaves no stock change without its stock-move row")
    st, body = push(OWNER, [rec("parts", "p-brake", {"name": "Brake pad", "qty": 10}, now)])
    check("the owner's count of 10 is stored", st == 200 and (stored("parts", "p-brake") or {}).get("qty") == 10,
          "answered %s %r" % (st, body))
    # A malformed record after the stock change is what used to make this push raise. It is refused on its
    # own now (C3 above), so here the write guard is made to fail on record "zz" instead: after the count
    # is written and before its stock-move row is, which is the same point in the push.
    real_guard = S._guard_write

    def guard_that_raises(store, rid, data, actor, existing, c=None):
        if rid == "zz":
            raise RuntimeError("the write guard failed part-way through a push")
        return real_guard(store, rid, data, actor, existing, c)
    S._guard_write = guard_that_raises
    try:
        st, body = push(STORE, [rec("parts", "p-brake", {"name": "Brake pad", "qty": 3}, now + 5),
                                rec("parts", "zz", {"name": "Brake shoe", "qty": 1}, now + 5)])
    finally:
        S._guard_write = real_guard
    check("the storekeeper's push is answered (%s), not dropped" % (st if st else "nothing"), st is not None)
    check("  ...with a 500: it did raise part-way, so the checks below are about something",
          st == 500 and readable_500(body), "answered %s %r" % (st, body))
    req("GET", "/pull?since=0", token=OWNER)  # any later request, from anybody
    qty = (stored("parts", "p-brake") or {}).get("qty")
    moves = count("stockmoves")
    check("the count changed only together with a stock-move row (qty %s, %d stock moves)" % (qty, moves),
          (qty == 10 and moves == 0) or (qty == 3 and moves >= 1))
    if st is not None and not 200 <= st < 300:
        check("a push that failed stored none of its records", qty == 10 and stored("parts", "zz") is None)

    srv.shutdown()
    print("\nRESULT: " + ("ALL PASS" if not FAILS else "%d FAILED -> %s" % (len(FAILS), FAILS)))
    return 1 if FAILS else 0


if __name__ == "__main__":
    sys.exit(main())
