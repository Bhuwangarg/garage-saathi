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

Telling a malformed input apart from a server fault (a 400, or refusing one bad record of a batch)
is a separate fix. The C3 inputs below are therefore held only to getting an answer, whatever it is.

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
    st, body = push(STORE, [rec("parts", "p-brake", {"name": "Brake pad", "qty": 3}, now + 5),
                            {"store": "parts", "id": "zz", "data": {"id": "zz"}, "updatedAt": "not-a-number"}])
    check("the storekeeper's push is answered (%s), not dropped" % (st if st else "nothing"), st is not None)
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
