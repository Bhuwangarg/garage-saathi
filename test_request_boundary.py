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

And so at every address (25 Dec): each field of each request is given in the wrong kind, and none is answered with a
server fault. Eighteen addresses were: a number where text belongs, a list that was none, half an emoji, a year past 9999.

Runs a real server on loopback against a throwaway SQLite file, on a port the OS picks.

    /usr/bin/python3 test_request_boundary.py
"""
import base64
import contextlib
import hashlib
import io
import json
import os
import socket
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid

os.environ["DB_PATH"] = tempfile.mktemp(suffix=".db")
os.environ["UPLOADS_DIR"] = tempfile.mkdtemp(prefix="gs-boundary-up-")
os.environ.pop("ENABLE_DEMO_SEED", None)
for _k in ("DATABASE_URL", "TURSO_URL", "TURSO_DATABASE_URL", "ITS_LOOKUP_USER", "ITS_LOOKUP_PASSWORD"):
    os.environ.pop(_k, None)
# Every address open, so that no early "not set up" hides what is behind it, but for the ITS lookup, which has a
# connection of its own: nothing leaves this machine (nothing_leaves).
SCRIPT, GPS, IMPORT, AGENT = ("%s-%s" % (k, uuid.uuid4().hex) for k in ("script", "gps", "import", "agent"))
os.environ.update(REDPRO_INGEST_TOKEN=SCRIPT, GPS_INGEST_TOKEN=GPS, IMPORT_TOKEN=IMPORT, WA_ALLOW_UNSIGNED="1", RATE_LIMIT_OFF="1",
                  AI_DAILY_LIMIT="1000000", SMTP_HOST="127.0.0.1", SMTP_PORT="9", CLAIM_MAIL_FROM="garage@example.com",
                  AGENT_KEYS="test:" + hashlib.sha256(AGENT.encode()).hexdigest(), AGENT_SCOPES="test:gps,crew,coaching,papers")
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


JPG = "data:image/jpeg;base64," + base64.b64encode(b"\xff\xd8\xff\xe0" + b"0" * 40).decode()
HALF = "\ud83d"                      # half an emoji: a field cut at its longest can end in one
WRONG = [7, -1.5, True, [1], [[]], [{"id": 5}], {"a": 1}, HALF, "x\u0000", 10 ** 30]


def requests(now):
    """{address: (a body as the apps send it, the bearer and the headers it needs)}. `@@` is another number each time."""
    draft = {"busId": "b-odd", "accidentAt": now, "place": "p", "note": "n", "photos": ["/uploads/a.jpg"], "attach": {"rc": True}}
    row = {"reviewId": "1@@", "tin": "T1", "stars": 3, "comment": "c", "tags": ["x"], "seats": ["1"], "caseNumber": "2@@",
           "notes": [{"at": "2026-12-20", "text": "x"}], "serviceId": "501", "driver1": "A", "routeIds": ["1"], "label": "l"}
    script = {"bearer": SCRIPT}
    out = {
        "/odometer/submit": ({"phone": "9000000000", "image": JPG, "dry": True}, {}),
        "/auth/login": ({"userId": "nobody", "pin": "0"}, {}),
        "/auth/users": ({"name": "Boundary @@", "role": "mechanic", "pin": S.random_pin(), "key": "key-of-sixteen-@@"}, {}),
        "/auth/users/rename": ({"id": "nobody", "name": "Boundary"}, {}),
        "/auth/users/delete": ({"id": "nobody"}, {}),
        "/auth/setpin": ({"userId": "nobody", "pin": S.random_pin(), "old": "0"}, {}),
        "/auth/register-roster": ({"crew": [{"id": "d-@@", "name": "Boundary Crew", "role": "driver"}]}, {}),
        "/admin/backfill-contacts": ({"records": [{"store": "drivers", "id": "d-@@", "data": {"id": "d-@@", "phone": "9000000001", "updatedAt": 5}}]}, {}),
        "/admin/import": ({"force": True, "records": [{"store": "buses", "id": "b-@@", "data": {"id": "b-@@"}, "updatedAt": now}]},
                          {"head": {"X-Import-Token": IMPORT}}),
        "/push": ({"records": [{"store": "buses", "id": "b-@@", "data": {"id": "b-@@", "updatedAt": now}, "updatedAt": now, "base": 1,
                                "touched": ["regNo"], "sending": "s"}]}, {}),
        "/upload": ({"data": JPG}, {}),
        "/upload/delete": ({"urls": ["/uploads/a.jpg"]}, {}),
        "/ai": ({"question": "q", "context": "c", "biz": "b"}, {}),
        "/ai/vision": ({"image": JPG, "prompt": "p"}, {}),
        "/ai/bill": ({"photo": JPG}, {}),
        "/ai/coaching/decide": ({"id": "n-odd", "decision": "approve", "hi": {"good": "g", "fix": "f", "tip": "t"}}, {}),
        "/push/subscribe": ({"subscription": {"endpoint": "https://push.example/x", "keys": {"p256dh": "a", "auth": "b"}}, "lang": "hi"}, {}),
        "/push/unsubscribe": ({"endpoint": "https://push.example/x"}, {}),
        "/its/lookup": ({"pnrs": ["12345"]}, {}),
        "/claim/preview": ({"incidentId": "i-odd", "draft": draft}, {}),
        "/claim/send": ({"incidentId": "i-odd", "draft": draft, "digest": "d"}, {}),
        "/bus/assign": ({"date": S.bustime_store.today_ist(), "serviceId": "501", "reg": "XX00OD0001"}, {}),
        "/bus/map": ({"rbId": "rb1", "itsId": "501", "confirm": True}, {}),
        "/gps/ingest": ({"events": [{"vehicleReg": "XX00 OD 0001", "lat": 26.9, "lng": 75.8, "speedKph": 70, "odometerKm": 5000, "ignition": True,
                                     "timestamp": "2026-12-25T10:00:00Z"}]}, {"bearer": GPS}),
    }
    for kind in ("reviews", "complaints", "assignments", "services"):
        out["/redpro/ingest?" + kind] = ({"kind": kind, "capturedAt": now, "rows": [row]}, script)
    return out


ODD = ["abc", "1.5", "NaN", "inf", "-1", "9" * 40, " ", "\u0000", "2026-13-45", "x" * 3000]
QUERIES = {
    "/changelog": {"store": "buses", "id": "b1", "by": "u", "before": "5", "limit": "5", "last": "1", "not": "gps"},
    "/pull": {"since": "0", "store": "buses", "defer": "gps", "renew": "1"},
    "/gps": {"busId": "b-new", "odo": "5", "reg": "XX00 ZZ 0009"}, "/gps/latest": {"reg": "XX"},
    "/bus/day": {"date": "2026-12-20"}, "/bus/now": {"x": "1"}, "/bus/fix": {"x": "1"},
    "/agent/coaching": {"approvedSince": "0"}, "/agent/bus-papers": {"reg": "XX"}, "/agent/crew": {"x": "1"},
    "/challans": {"rc_no": "XX00OD0001", "again": "1"},
}


def places(v, at=()):
    """The path to every value in a body, down through its lists and objects."""
    if at:
        yield at
    for k in v if isinstance(v, dict) else range(min(len(v), 1)) if isinstance(v, list) else ():
        yield from places(v[k], at + (k,))


def put(v, at, x):
    v = json.loads(json.dumps(v))
    here = v
    for k in at[:-1]:
        here = here[k]
    here[at[-1]] = x
    return v


@contextlib.contextmanager
def nothing_leaves():
    real, keys = urllib.request.urlopen, (S.ANTHROPIC_API_KEY, S.ECHALLAN_API_KEY)

    def here_only(r, *a, **k):
        if not (r if isinstance(r, str) else r.full_url).startswith(BASE):
            raise urllib.error.URLError("this test asks nobody else")
        return real(r, *a, **k)
    urllib.request.urlopen, S.ANTHROPIC_API_KEY, S.ECHALLAN_API_KEY = here_only, "not-a-key", "not-a-key"
    try:
        yield
    finally:
        urllib.request.urlopen, (S.ANTHROPIC_API_KEY, S.ECHALLAN_API_KEY) = real, keys


def every_address(owner, now):
    print("\nEvery address, each field of what it is sent in the wrong kind")
    S.push([rec("buses", "b-odd", {"regNo": "XX00 OD 0001"}, now), rec("incidents", "i-odd", {"busId": "b-odd", "at": now, "type": "accident"}, now),
            rec("coachai", "n-odd", {"crewId": "d1", "status": "draft", "hi": {"good": "a", "fix": "b", "tip": "c"}}, now)], None)
    c = S.db()
    c.execute("INSERT INTO bt_services(service_id, route, origin, dest, start, active) VALUES('501','R','A','B','10:00',1)")
    c.commit()
    c.close()
    turn = [0]

    def send(path, body, how):
        turn[0] += 1
        h = dict(how.get("head") or {}, **{"Content-Type": "application/json", "Authorization": "Bearer " + how.get("bearer", owner)})
        r = urllib.request.Request(BASE + path.split("?")[0], method="POST", headers=h,
                                   data=json.dumps(body).replace("@@", str(turn[0])).encode())
        try:
            with urllib.request.urlopen(r, timeout=20) as resp:
                return resp.status, resp.read()
        except urllib.error.HTTPError as e:
            return e.code, e.read()
    # 502 and 503 are given on purpose: whoever was asked beyond this server did not answer, or is not set up.
    fault = lambda st, body: st >= 500 and st not in (501, 502, 503) or b'"server error"' in body
    table, asked, good = requests(now), 0, {}
    with nothing_leaves(), contextlib.redirect_stdout(io.StringIO()):
        bad = []
        for path, (body, how) in table.items():
            good[path] = send(path, body, how)[0]
            for at in places(body):
                for x in WRONG:
                    st, answer = send(path, put(body, at, x), how)
                    asked += 1
                    if fault(st, answer):
                        bad.append("%s %s = %s" % (path, ".".join(map(str, at)), json.dumps(x)[:24]))
        for path, q in QUERIES.items():
            for k in q:
                for x in ODD:
                    r = urllib.request.Request(BASE + path + "?" + urllib.parse.urlencode(dict(q, **{k: x})), headers={
                        "Authorization": "Agent " + AGENT if path.startswith("/agent/") else "Bearer " + owner})
                    try:
                        with urllib.request.urlopen(r, timeout=20) as resp:
                            st, answer = resp.status, resp.read()
                            json.loads(answer, parse_constant=lambda t: 1 / 0)      # NaN is no JSON a browser reads
                    except urllib.error.HTTPError as e:
                        st, answer = e.code, e.read()
                    except (ValueError, ZeroDivisionError):
                        st, answer = 599, b""
                    asked += 1
                    if fault(st, answer):
                        bad.append("GET %s %s = %s" % (path, k, x[:24]))
    check("%d requests to %d addresses, and none is answered with a server fault" % (asked, len(table) + len(QUERIES)),
          asked > 2000 and not bad, "%d were, such as: %s" % (len(bad), "; ".join(bad[:6])))
    behind = {"/auth/login": 401, "/auth/setpin": 404, "/auth/users/rename": 404, "/auth/users/delete": 404, "/ai": 502, "/ai/vision": 502,
              "/ai/bill": 502, "/its/lookup": 503, "/claim/send": 409, "/push/subscribe": 400}
    wrong = {p: st for p, st in good.items() if st != behind.get(p, 200)}
    check("each of them does its work when it is asked rightly, so that the wrong field was read", not wrong, "%r" % wrong)
    st, body = req("POST", "/auth/users", {"name": ["Boundary"], "role": "mechanic", "pin": S.random_pin()}, token=owner)
    check("and what is wrong is said by its name", st == 400 and body == {"ok": False, "error": "name must be text"}, "%s %r" % (st, body))
    st, body = req("POST", "/upload/delete", {"urls": "/uploads/a.jpg"}, token=owner)
    check("a list likewise", st == 400 and body == {"ok": False, "error": "urls must be a list"}, "%s %r" % (st, body))
    st, body = req("POST", "/auth/users", raw=json.dumps({"name": "Boundary " + HALF, "role": "mechanic", "pin": S.random_pin()}).encode(), token=owner)
    check("a name that ends in half an emoji is kept, without that half", st == 200 and body["user"]["name"] == "Boundary \ufffd", "%s %r" % (st, body))
    uid = body["user"]["id"]
    got = [req("POST", "/auth/users/" + what, dict(more, id=uid + "\0"), token=owner)[0] for what, more in (("rename", {"name": "Another"}), ("delete", {}))]
    c = S.db()
    here = c.execute("SELECT name FROM users WHERE id=?", (uid,)).fetchone()
    c.close()
    check("an id is not mended into another one: that login is neither renamed nor deleted", got == [400, 400] and here and here[0] == "Boundary \ufffd",
          "%r %r" % (got, here))
    st, body = req("POST", "/auth/register-roster", {"crew": [7, {"id": 5, "name": "x", "role": "driver"}, {"id": "d-fine", "name": ["x"], "role": "driver"}]}, token=owner)
    check("of the crew's list the one that can be read gets its login", st == 200 and list(body["pins"]) == ["d-fine"], "%s %r" % (st, body))
    r = urllib.request.Request(BASE + "/redpro/ingest", method="POST", headers={"Content-Type": "application/json", "Authorization": "Bearer " + SCRIPT}, data=json.dumps(
        {"kind": "reviews", "rows": [{"reviewId": "odd1", "stars": 3, "tags": 5}, {"reviewId": "fine1", "stars": 4, "tags": ["x"]}]}).encode())
    with urllib.request.urlopen(r, timeout=20) as resp:
        resp.read()
    check("of the collector's page both reviews are kept, the odd one without its tags",
          (stored("rbreviews", "rv-odd1") or {}).get("tags") == [] and (stored("rbreviews", "rv-fine1") or {}).get("tags") == ["x"])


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
        ("GET /changelog?by=%00, which Postgres raises on", 400, lambda: req("GET", "/changelog?by=a%00b", token=OWNER)),
        ("GET /changelog?before=10**30", 400, lambda: req("GET", "/changelog?before=%d" % 10 ** 30, token=OWNER)),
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

    every_address(OWNER, now)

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
