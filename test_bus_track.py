#!/usr/bin/env python3
"""The sender of our buses' positions to Mahalaxmi OS (bus_track.py, docs/v2/plan/bus-track-sender.md).

Everything goes to a made-up Mahalaxmi OS on loopback that answers what a check tells it to; nothing here can reach the
real one. The clock and the waiting are the test's own, so a retry of five minutes takes none. What must hold:

  - switched off: no read, no table, nothing sent. Half a switch, or an address without https, is off too
  - a message is as docs/tools/bus-track.md says: four whole numbers a point, oldest first, 40 buses, 550 points, 20,000 bytes
  - a bus's place moves on status 200 alone, taken or not
  - no answer, 429 and every 5xx: the same bytes again after 30 s, 1, 2, 5 and 5 minutes, and nothing new of those buses
  - 401 and 403 stop it, any other 4xx holds that message's buses, 409 goes again under a new number; /health tells
  - a run that is killed while it waits for an answer, and two runs at once
  - /gps/ingest does not wait for a Mahalaxmi OS that hangs

    python3 test_bus_track.py

On SQLite, as every suite. test_bus_track_pg.py runs this file once more on Postgres, which production has.
"""
import json
import os
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
CRON, KEY, GPS = "test-cron-secret-0123456789", "tl_" + "k" * 43, "test-gps-token-0123456789abcdef"
SWITCH = ("MAHALAXMI_OS_URL", "MAHALAXMI_OS_KEY", "CRON_SECRET", "AI_CRON_TOKEN", "VERCEL_DEPLOYMENT_ID")
H = 3600 * 1000
fails = []


def check(name, cond, more=""):
    print(("  ok  " if cond else " FAIL ") + name + ("" if cond or more == "" else "   -> %s" % (more,)))
    if not cond:
        fails.append(name)


class FakeOs(BaseHTTPRequestHandler):
    """`answers`: what the next requests get, then `always`. An answer is (status, body); "drop" closes the connection
    without a word, "hang" says nothing until `go` is set."""
    got, answers, always, go = [], [], (200, {"taken": True}), threading.Event()

    def do_POST(self):
        raw = self.rfile.read(int(self.headers.get("Content-Length") or 0))
        FakeOs.got.append((self.path, self.headers.get("Authorization"), raw))
        a = FakeOs.answers.pop(0) if FakeOs.answers else FakeOs.always
        if a == "hang":
            FakeOs.go.wait(30)
            a = "drop"
        if a == "drop":
            self.close_connection = True
            return
        body = a[1] if isinstance(a[1], bytes) else json.dumps(a[1]).encode()
        self.send_response(a[0])
        if a[0] in (301, 302, 307):
            self.send_header("Location", "/elsewhere")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    do_GET = do_POST

    def log_message(self, *a):
        pass


def serve(handler):
    srv = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    srv.daemon_threads = True
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, "http://127.0.0.1:%d" % srv.server_address[1]


FAKE, FAKE_URL = serve(FakeOs)
for k in ("DATABASE_URL", "TURSO_URL", "TURSO_DATABASE_URL", "ENABLE_DEMO_SEED", "BUS_REPORT_TO") + SWITCH:
    os.environ.pop(k, None)
os.environ.update(DB_PATH=tempfile.mktemp(suffix=".db"), GPS_INGEST_TOKEN=GPS, CRON_SECRET=CRON,
                  MAHALAXMI_OS_URL=FAKE_URL + "/from/tools", MAHALAXMI_OS_KEY=KEY)
PG = os.environ.get("GS_BUS_TRACK_PG", "")       # a scratch database, from test_bus_track_pg.py
if PG:
    os.environ["DATABASE_URL"] = PG
import sync_server as S  # noqa: E402
import bus_track as T    # noqa: E402
import bustime_store as B  # noqa: E402


class Clock:
    def __init__(self, ms=None):
        self.ms, self.slept = ms or B.now_ms(), []

    def __call__(self):
        return self.ms

    def sleep(self, seconds):
        self.slept.append(seconds)
        self.ms += int(seconds * 1000) + 1


def sql(q, args=()):
    c = S.db()
    try:
        rows = c.execute(q, args).fetchall()
        c.commit()
        return rows
    finally:
        c.close()


def fresh(*answers, always=(200, {"taken": True})):
    for t in T.TABLES + ("bt_pings", "gpslive", "bt_stops", "bt_services"):
        sql("DELETE FROM " + t)
    FakeOs.got, FakeOs.answers, FakeOs.always = [], list(answers), always


def pings(reg, points):
    """points: (ms, lat, lng, speed). As /gps/ingest leaves them: the bus in gpslive, its positions in bt_pings."""
    c = S.db()
    c.execute("INSERT INTO gpslive(reg,data,at) VALUES(?,'{}',0) ON CONFLICT(reg) DO NOTHING", (reg,))
    c.commit()
    B.add_pings(c, reg, points)
    c.close()


def near(reg, now, *ago_s):
    pings(reg, [(now - a * 1000, 26.9124, 75.7873, 50) for a in ago_s])


def go(clock, env=None):
    return T.run(S._bus_db, T.settings(env or os.environ), now=clock, sleep=clock.sleep)


def sent(i=None):
    out = [json.loads(g[2]) for g in FakeOs.got]
    return out if i is None else out[i]


def cursors():
    return dict(sql("SELECT reg, at FROM bt_track_cursor"))


def get(url, auth=None, body=None):
    req = urllib.request.Request(url, data=None if body is None else json.dumps(body).encode())
    if auth:
        req.add_header("Authorization", "Bearer " + auth)
    try:
        with urllib.request.urlopen(req, timeout=40) as r:
            return r.status, json.loads(r.read() or b"null")
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"null")


OFF = r'''
import os, sys, json
sys.path.insert(0, os.environ["GS_TEST_REPO"])
import sync_server as S, bus_track as T
S.bootstrap()
c = S.db()
made = [r[0] for r in c.execute("SELECT name FROM sqlite_master WHERE name LIKE 'bt_track%'").fetchall()]
c.close()
asked = []
S.db = lambda: asked.append(1) or (_ for _ in ()).throw(RuntimeError("asked the database"))
T.post = lambda *a, **k: asked.append(2)
print("OUT " + json.dumps([made, S.bus_track_run(None), S._bus_track_health(), asked]))
'''


def child(code, tmp, **env):
    e = {k: v for k, v in os.environ.items() if k not in SWITCH + ("DATABASE_URL",)}
    e.update(GS_TEST_REPO=HERE, PYTHONDONTWRITEBYTECODE="1", DB_PATH=os.path.join(tmp, "o.db"))
    e.update(env)
    return subprocess.Popen([sys.executable, "-W", "ignore", "-c", code], env=e, cwd=tmp, text=True,
                            stdout=subprocess.PIPE, stderr=subprocess.PIPE)


def test_off():
    print("Switched off")
    fresh()
    with tempfile.TemporaryDirectory() as tmp:
        for name, env in (("with nothing set", {}), ("with an address and no key", {"MAHALAXMI_OS_URL": FAKE_URL}),
                          ("with a key and no address", {"MAHALAXMI_OS_KEY": KEY}),
                          ("with an address without https", {"MAHALAXMI_OS_URL": "http://os.example/from/tools", "MAHALAXMI_OS_KEY": KEY}),
                          ("with a key that no header can carry", {"MAHALAXMI_OS_URL": FAKE_URL, "MAHALAXMI_OS_KEY": "a\nb"})):
            o, e = child(OFF, tmp, **env).communicate(timeout=60)
            line = next((ln for ln in o.splitlines() if ln.startswith("OUT ")), None)
            made, ran, health, asked = json.loads(line[4:]) if line else (None, None, e[-600:], None)
            check(name + ": no table, no read, nothing sent", (made, ran, asked) == ([], [200, {"ok": True, "on": False}], []),
                  (made, ran, asked, health))
            check("...and /health says it is off", isinstance(health, dict) and health.get("on") is False, health)
    check("nothing came to Mahalaxmi OS", FakeOs.got == [])


def test_message():
    print("The message")
    fresh()
    clock = Clock()
    t = clock.ms - 60000
    pings("RJ00XX0001", [(t + 999, 26.91244, 75.78726, 52.4), (t - 30000, 26.9131, 75.779, None)])
    pings("RJ00XX0002", [(t - 90000, 27.0, 76.0, 0)])
    out = go(clock)
    m = sent(0)
    check("one message with both buses", len(FakeOs.got) == 1 and sorted(x["bus"] for x in m["tracks"]) == ["RJ00XX0001", "RJ00XX0002"], m)
    check("to the address, with the key", FakeOs.got[0][:2] == ("/from/tools", "Bearer " + KEY), FakeOs.got[0][:2])
    check("no field but the four of the page", set(m) == {"id", "what", "at", "tracks"} and m["what"] == "bus_track"
          and all(set(x) == {"bus", "points"} for x in m["tracks"]))
    one = next(x["points"] for x in m["tracks"] if x["bus"] == "RJ00XX0001")
    check("points oldest first, in whole numbers", one == [[(t - 30000) // 1000, 269131, 757790, 0], [(t + 999) // 1000, 269124, 757873, 52]], one)
    check("`at` is the newest point, in Indian time", m["at"] == B.ms_to_ist(t + 999, "%Y-%m-%dT%H:%M:%S+05:30"), m["at"])
    check("the number is one that the door takes", m["id"].startswith("gs-") and 8 <= len(m["id"]) <= 80)
    check("the places of both are kept", cursors() == {"RJ00XX0001": t + 999, "RJ00XX0002": t - 90000}, cursors())
    check("nothing waits", sql("SELECT COUNT(*) FROM bt_track_out")[0][0] == 0 and out["sent"] == 1, out)
    go(clock)
    check("nothing new: nothing sent", len(FakeOs.got) == 1)
    near("RJ00XX0001", clock.ms, 5)
    go(clock)
    check("then only what came after", sent(1)["tracks"] == [{"bus": "RJ00XX0001", "points": [[(clock.ms - 5000) // 1000, 269124, 757873, 50]]}])
    pings("RJ00XX0001", [(clock.ms + 90 * 60000, 26.9, 75.7, 9)])
    go(clock)
    check("a tracker whose clock runs ahead is not sent before its time", len(FakeOs.got) == 2)
    near("X" * 21, clock.ms, 5)
    go(clock)
    check("a device name of more than 20 signs is no plate, and spoils no message", len(FakeOs.got) == 2)
    check("an address without a path gets the door's", T.settings({"MAHALAXMI_OS_URL": "https://os.example/", "MAHALAXMI_OS_KEY": "k"}).path == "/from/tools")


def test_200():
    print("Status 200, taken or not")
    for body in ({"taken": False, "why": "No point in this message could be used."}, b"<html>starting</html>"):
        fresh((200, body))
        clock = Clock()
        near("RJ00XX0001", clock.ms, 10)
        go(clock)
        check("%s: the place moves and it is not sent again" % str(body)[:30], cursors() == {"RJ00XX0001": clock.ms - 10000}, cursors())
        go(clock)
        check("...", len(FakeOs.got) == 1)


def test_again():
    print("No answer, and sending again")
    for name, a in (("no answer", "drop"), ("503", (503, {"error": "not_written"})), ("429", (429, {"error": "too_many"})),
                    ("500 in plain words", (500, b"oops"))):
        fresh(always=a)
        clock = Clock()
        near("RJ00XX0001", clock.ms, 10)
        times = []
        start = clock.ms
        while clock.ms < start + 21 * 60000:
            n, t0 = len(FakeOs.got), clock.ms
            real = T.post
            T.post = lambda *x, **k: times.append((clock.ms - start) / 1000) or real(*x, **k)
            try:
                go(clock)
            finally:
                T.post = real
            near("RJ00XX0001", clock.ms, 1)                     # its next positions come meanwhile
            clock.ms = max(clock.ms, t0 + 120000) if clock.ms < t0 + 120000 else t0 + 240000
        gaps = [b - a for a, b in zip(times, times[1:])]
        check(name + ": the same bytes every time, and nothing else", len(FakeOs.got) > 5 and len({g[2] for g in FakeOs.got}) == 1, len({g[2] for g in FakeOs.got}))
        check("...after 30 s, 1, 2, 5, 5 minutes (a run every 2 minutes: never sooner, 2 minutes later at most)",
              all(w <= g <= w + 121 for g, w in zip(gaps, (30, 60, 120, 300, 300))) and gaps[0] < 32 and gaps[1] < 62, gaps)
        check("...and the bus's place has not moved", cursors() == {})
        FakeOs.always = (200, {"taken": True})
        clock.ms += 6 * 60000
        go(clock)
        again, then = FakeOs.got[-2:]
        check("answered at last: first the same bytes, then what came meanwhile", again[2] == FakeOs.got[0][2] and then[2] != again[2]
              and min(p[0] for p in json.loads(then[2])["tracks"][0]["points"]) > max(p[0] for p in json.loads(again[2])["tracks"][0]["points"]))
    fresh("drop", (503, {}))
    clock = Clock()
    for i in range(45):
        near("RJ00XX%04d" % i, clock.ms, 10)
    go(clock)
    first = {x["bus"] for x in sent(0)["tracks"]}
    check("nothing new while nobody answers, in that run", len(first) == 40 and {g[2] for g in FakeOs.got[:2]} == {FakeOs.got[0][2]})
    fresh(always="drop")
    for i in range(45):
        near("RJ00XX%04d" % i, clock.ms, 10)
    go(clock)
    n = len(FakeOs.got)
    FakeOs.always = (200, {"taken": True})
    near("RJ00XX0000", clock.ms, 0)
    sql("UPDATE bt_track_out SET next_at=next_at+600000")
    go(clock)
    held = {x["bus"] for x in sent(0)["tracks"]}
    free = {x["bus"] for g in sent()[n:] for x in g["tracks"]}
    check("the next run sends the other buses, and none that waits", len(free) == 5 and not free & held, free)


def test_refused():
    print("The other answers")
    for code, err in ((401, "unknown_key"), (403, "not_for_this_tool")):
        fresh((code, {"error": err}))
        clock = Clock()
        near("RJ00XX0001", clock.ms, 10)
        out = go(clock)
        for _ in range(5):
            clock.ms += 130000
            near("RJ00XX0001", clock.ms, 10)
            go(clock)
        check("%d: it stops" % code, len(FakeOs.got) == 1 and cursors() == {}, len(FakeOs.got))
        h = S._bus_track_health()
        check("...and /health raises it", h["on"] and h["raise"] and str(code) in h["alarm"], h)
        check("...naming neither key, bus nor place", KEY not in json.dumps(h) and "RJ00" not in json.dumps(h))
        go(clock, dict(os.environ, MAHALAXMI_OS_KEY="tl_new"))
        check("a new key starts it again, with the same message", len(FakeOs.got) >= 3 and FakeOs.got[1][2] == FakeOs.got[0][2]
              and FakeOs.got[1][1] == "Bearer tl_new" and len(cursors()) == 1)
        check("...and the alarm is over", not T.health(S._bus_db, clock.ms)["alarm"])
    for code, err in ((413, {"error": "too_long"}), (422, {"error": "malformed", "fields": ["tracks"]}), (404, b"nothing here"), (302, b"")):
        fresh((code, err))
        clock = Clock()
        near("RJ00XX0001", clock.ms, 10)
        go(clock)
        clock.ms += 600000
        near("RJ00XX0001", clock.ms, 10)
        near("RJ00XX0002", clock.ms, 10)
        go(clock)
        check("%d: never again by itself, and its bus waits; the others go on" % code, len(FakeOs.got) == 2
              and [x["bus"] for x in sent(1)["tracks"]] == ["RJ00XX0002"] and list(cursors()) == ["RJ00XX0002"], sent())
        check("...and /health raises it", str(code) in (T.health(S._bus_db, clock.ms - 600000)["alarm"] or ""))
        go(clock, dict(os.environ, VERCEL_DEPLOYMENT_ID="dpl_next"))
        check("a new deployment tries once more, under a new number, with every point", len(FakeOs.got) == 3
              and sent(2)["id"] != sent(0)["id"] and len(sent(2)["tracks"][0]["points"]) == 2)
    fresh((409, {"error": "number_used"}))
    clock = Clock()
    near("RJ00XX0001", clock.ms, 10)
    go(clock)
    check("409: the place has not moved", len(FakeOs.got) == 1 and cursors() == {})
    clock.ms += 120000
    go(clock)
    check("...and the same points go under a new number", len(FakeOs.got) == 2 and sent(1)["id"] != sent(0)["id"]
          and sent(1)["tracks"] == sent(0)["tracks"] and len(cursors()) == 1)


def test_backlog():
    print("After a break")
    fresh()
    clock = Clock()
    now = clock.ms
    want = {}
    for i in range(50):
        reg = "RJ00XX%04d" % i
        want[reg] = [now - k * 60000 - i for k in range(60)][::-1]
        pings(reg, [(at, 26.9124, 75.7873, 50) for at in want[reg]])
    for _ in range(20):
        if cursors() == {r: w[-1] for r, w in want.items()}:
            break
        go(clock)
        clock.ms += 20000
    ms = sent()
    got = {}
    for m in ms:
        for x in m["tracks"]:
            got.setdefault(x["bus"], []).extend(p[0] for p in x["points"])
    check("every point once, each bus's in order", got == {r: [a // 1000 for a in w] for r, w in want.items()})
    check("550 points, 40 buses, 20,000 bytes at most", all(len(m["tracks"]) <= 40 and sum(len(x["points"]) for x in m["tracks"]) <= 550 for m in ms)
          and all(len(g[2]) <= 20000 for g in FakeOs.got))
    check("and full messages: 3,000 points in 6 or 7", len(ms) in (6, 7), len(ms))
    newest = [max(p[0] for x in m["tracks"] for p in x["points"]) for m in ms]
    oldest_left = [min(p[0] for m in ms[i:] for x in m["tracks"] for p in x["points"]) for i in range(len(ms))]
    check("the oldest first", all(min(p[0] for x in m["tracks"] for p in x["points"]) == oldest_left[i] for i, m in enumerate(ms)), newest)
    check("3 seconds between two: 20 a minute at most", clock.slept and all(2.9 <= s <= 3.1 for s in clock.slept), clock.slept[:5])

    fresh()
    pings("RJ00XX0001", [(now - k * 1000, -89.98765, -179.98765, 1234567) for k in range(560)])
    go(clock)
    check("20,000 bytes hold also with the longest numbers", len(FakeOs.got) == 2 and all(len(g[2]) <= 20000 for g in FakeOs.got)
          and sum(len(m["tracks"][0]["points"]) for m in sent()) == 560, [len(g[2]) for g in FakeOs.got])

    fresh()
    pings("RJ00XX0001", [(now - 47 * H - 60000, 26.9, 75.7, 9), (now - 47 * H + 60000, 26.9, 75.7, 9)])
    clock = Clock(now)
    go(clock)
    check("nothing older than 47 hours", [p[0] for p in sent(0)["tracks"][0]["points"]] == [(now - 47 * H + 60000) // 1000])
    fresh(always="drop")
    pings("RJ00XX0001", [(now - 46 * H, 26.9, 75.7, 9)])
    clock = Clock(now)
    go(clock)
    FakeOs.got, FakeOs.always = [], (200, {"taken": True})
    clock.ms = now + 2 * H
    near("RJ00XX0001", clock.ms, 10)
    go(clock)
    check("a message that grew older than 47 hours while it waited is given up, and the bus goes on", len(FakeOs.got) == 1
          and [p[0] for p in sent(0)["tracks"][0]["points"]] == [(clock.ms - 10000) // 1000], sent())

    fresh()
    clock = Clock(now)
    pings("RJ00XX0001", [(now - k * 1000, 26.9, 75.7, 9) for k in range(40000)])
    t0 = clock.ms
    go(clock)
    check("a run ends within 2 minutes however much there is", clock.ms - t0 < 120000 and len(FakeOs.got) > 20, (clock.ms - t0, len(FakeOs.got)))
    n = len(FakeOs.got)
    go(clock)
    check("and the next one goes on where it stopped", min(p[0] for p in sent(n)["tracks"][0]["points"])
          == max(p[0] for p in sent(n - 1)["tracks"][0]["points"]) + 1)


def test_reads():
    print("What it reads")
    fresh()
    clock = Clock()
    for i in range(80):
        pings("RJ00XX%04d" % i, [(clock.ms - k * 60000, 26.9, 75.7, 9) for k in range(300)])
    sql("INSERT INTO bt_track_cursor(reg, at) SELECT reg, ? FROM gpslive", (clock.ms - 100000,))
    rows, real = [], S._bus_db

    class Count:
        def __init__(self, c):
            self.c = c

        def execute(self, q, a=()):
            r = self.c.execute(q, a).fetchall()
            if "bt_pings" in q or "bt_stops" in q:
                rows.append((q, len(r), a))
            return type("R", (), {"fetchall": lambda s: r, "fetchone": lambda s: r[0] if r else None})()

        def commit(self):
            self.c.commit()
    T.run(lambda fn: real(lambda c: fn(Count(c))), T.settings(os.environ), now=clock, sleep=clock.sleep)
    n = sum(k for q, k, _ in rows if "bt_pings" in q)
    check("80 buses with 2 new positions each among 24,000: 2 messages, %d rows read" % n, len(FakeOs.got) == 2 and n <= 240, n)
    q, a = next((q, a) for q, _, a in rows if "bt_pings" in q)
    if PG:
        sql("ANALYZE bt_pings")     # a table as it is in use: Postgres has counted it, and knows which index is short
    plan = " ".join(str(r) for r in sql(("EXPLAIN " if PG else "EXPLAIN QUERY PLAN ") + q, a))
    check("by the index alone, never the whole table", "Seq Scan on bt_pings" not in plan and "Index Scan using bt_pings_pkey" in plan if PG
          else "SEARCH bt_pings" in plan and "SCAN bt_pings" not in plan, plan[:300])
    rows.clear()
    clock.ms += 120000
    T.run(lambda fn: real(lambda c: fn(Count(c))), T.settings(os.environ), now=clock, sleep=clock.sleep)
    check("the timetable is not read every 2 minutes", not [q for q, k, _ in rows if "bt_stops" in q], rows)


def timetable(rows):
    c = S.db()
    B.import_schedule(c, [{"service_id": s, "route": "Alpha → Echo", "seq": i, "stop": n, "lat": la, "lng": lo, "time": "10:00"}
                          for s, i, n, la, lo in rows])
    c.close()


def test_stops():
    print("stop_where")
    fresh()
    clock = Clock()
    stops = [("501", 0, "Alpha: Gate 1", 26.9, 75.7), ("501", 1, "Alpha: Gate 2", 26.95, 75.75), ("501", 2, "Bravo: Chowk", 27.1, 76.1),
             ("502", 0, "Alpha: Gate 2", 26.95, 75.75), ("DRAFT", 0, "Alpha: Gate 1", 26.9, 75.7)]
    timetable(stops)
    near("RJ00XX0001", clock.ms, 10)
    go(clock)
    ms = sent()
    check("the positions first", ms[0]["what"] == "bus_track")
    check("one for each town of each service, at the place the bus comes to first",
          [(m["service_no"], m["stop"], m["lat4"], m["lng4"]) for m in ms[1:]] ==
          [(501, "Alpha", 269000, 757000), (501, "Bravo", 271000, 761000), (502, "Alpha", 269500, 757500)], ms[1:])
    check("no field but the seven of the page", all(set(m) == {"id", "what", "at", "service_no", "stop", "lat4", "lng4"} and m["what"] == "stop_where" for m in ms[1:]))
    clock.ms += 2 * H
    go(clock)
    check("once", len(FakeOs.got) == 4)
    timetable([s if s[:2] != ("501", 2) else ("501", 2, "Bravo: Chowk", 27.2, 76.1) for s in stops])
    clock.ms += 2 * H
    go(clock)
    check("and again when its place changes", [(m["stop"], m["lat4"]) for m in sent()[4:]] == [("Bravo", 272000)], sent()[4:])
    fresh((200, {"taken": False, "why": "This bus does not go there."}), (503, {}), (503, {}))
    timetable(stops[:1] + stops[2:3])
    clock = Clock()
    go(clock)
    check("not taken is an answer, and why is kept", sql("SELECT town, why FROM bt_track_stops") == [("Alpha", "This bus does not go there.")])
    check("no answer: again after 1 minute, then not before 5 more, the same bytes", [round(s) for s in clock.slept] == [3, 60]
          and len({g[2] for g in FakeOs.got[1:]}) == 1 and len(FakeOs.got) == 3, (clock.slept, len(FakeOs.got)))
    near("RJ00XX0001", clock.ms, 1)
    go(clock)
    check("and the positions do not wait for it", sent(3)["what"] == "bus_track" and len(cursors()) == 1)


WHERE = ("DB_PATH", "MAHALAXMI_OS_URL", "MAHALAXMI_OS_KEY", "CRON_SECRET") + (("DATABASE_URL",) if PG else ())
ONE_RUN = r'''
import os, sys
sys.path.insert(0, os.environ["GS_TEST_REPO"])
import sync_server as S
print(S.bus_track_run("Bearer " + os.environ["CRON_SECRET"]))
'''


def test_killed_and_two():
    print("A run that is killed, and two at once")
    fresh("hang")
    FakeOs.go.clear()
    near("RJ00XX0001", B.now_ms(), 10)
    with tempfile.TemporaryDirectory() as tmp:
        p = child(ONE_RUN, tmp, **{k: os.environ[k] for k in WHERE})
        until = time.time() + 40
        while not FakeOs.got and time.time() < until:
            time.sleep(0.05)
        p.kill()
        p.communicate()
    FakeOs.go.set()
    check("killed while it waits for the answer: the message is kept", len(FakeOs.got) == 1 and sql("SELECT tries FROM bt_track_out") == [(1,)])
    clock = Clock()
    near("RJ00XX0001", clock.ms, 1)
    out = go(clock)
    check("its turn is still its own for a while", out.get("busy") and len(FakeOs.got) == 1, out)
    clock.ms += 125000
    go(clock)
    check("then another process sends the same bytes, and goes on", FakeOs.got[1][2] == FakeOs.got[0][2] and len(FakeOs.got) == 3
          and len(cursors()) == 1 and len(sent(2)["tracks"][0]["points"]) == 1, len(FakeOs.got))

    fresh()
    for i in range(60):
        near("RJ00XX%04d" % i, B.now_ms(), 10, 20)
    outs, gate = [], threading.Barrier(4)

    def one():
        gate.wait()
        outs.append(T.run(S._bus_db, T.settings(os.environ)))
    ts = [threading.Thread(target=one) for _ in range(4)]
    [t.start() for t in ts]
    [t.join(60) for t in ts]
    seen = [(x["bus"], p[0]) for m in sent() for x in m["tracks"] for p in x["points"]]
    check("four at once: one sends, three leave", sorted(bool(o.get("busy")) for o in outs) == [False, True, True, True], outs)
    check("and no point goes twice", len(seen) == 120 and len(set(seen)) == 120, len(seen))
    if not PG:
        return                      # several containers on one database: production, and Postgres
    fresh()
    for i in range(60):
        near("RJ00XX%04d" % i, B.now_ms(), 10, 20)
    with tempfile.TemporaryDirectory() as tmp:
        ps = [child(ONE_RUN, tmp, **{k: os.environ[k] for k in WHERE}) for _ in range(4)]
        outs = [p.communicate(timeout=90)[0] for p in ps]
    seen = [(x["bus"], p[0]) for m in sent() for x in m["tracks"] for p in x["points"]]
    check("four processes at once: no point goes twice, and every one ends well", len(seen) == 120 and len(set(seen)) == 120
          and all("(200, " in o for o in outs), (len(seen), outs))


def test_server():
    print("The server's door")
    srv, base = serve(S.Handler)
    fresh()
    near("RJ00XX0001", B.now_ms(), 10)
    check("no secret: 401, and nothing sent", get(base + "/bus/track")[0] == 401 and get(base + "/bus/track", "wrong")[0] == 401 and not FakeOs.got)
    st, js = get(base + "/bus/track", CRON)
    check("the timer's secret runs it", (st, js.get("sent")) == (200, 1) and len(FakeOs.got) == 1, js)
    h = get(base + "/health")[1]["busTrack"]
    check("/health says when Mahalaxmi OS last answered", h["on"] and h["timer"] and h["alarm"] is None and abs(h["lastAnswer"] - B.now_ms()) < 60000, h)
    os.environ.pop("CRON_SECRET")
    check("without CRON_SECRET the door is shut, and /health says that the timer cannot come in",
          get(base + "/bus/track", "")[0] == 401 and get(base + "/health")[1]["busTrack"]["timer"] is False)
    os.environ["CRON_SECRET"] = CRON
    with open(os.path.join(HERE, "vercel.json"), encoding="utf-8") as f:
        crons = {c["path"]: c["schedule"] for c in json.load(f)["crons"]}
    check("the host calls it every 2 minutes, and still /health", crons == {"/health": "*/2 * * * *", "/bus/track": "*/2 * * * *"}, crons)

    print("A Mahalaxmi OS that hangs")
    fresh("hang")
    FakeOs.go.clear()
    near("RJ00XX0001", B.now_ms(), 10)
    done = []
    t = threading.Thread(target=lambda: done.append(get(base + "/bus/track", CRON)), daemon=True)
    t.start()
    until = time.time() + 20
    while not FakeOs.got and time.time() < until:
        time.sleep(0.02)
    took = []
    for i in range(5):
        t0 = time.time()
        st, js = get(base + "/gps/ingest", GPS, {"events": [{"vehicleReg": "RJ00 XX 0001", "lat": 26.9, "lng": 75.7, "speedKph": 40, "ignition": True,
                     "odometerKm": 1, "timestamp": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(time.time() - i))}]})
        took.append(time.time() - t0)
        check("/gps/ingest answers meanwhile (%.2f s)" % took[-1], st == 200 and js["accepted"] == 1 and took[-1] < 2)
    check("the sender was waiting all that time", not done)
    check("and the positions are kept", sql("SELECT COUNT(*) FROM bt_pings")[0][0] >= 4)
    FakeOs.go.set()
    t.join(60)
    srv.shutdown()

    print("An answer that never ends")
    import socket
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    s.listen(1)

    def drip():
        conn, _ = s.accept()
        try:
            conn.sendall(b"HTTP/1.1 200 OK\r\n")
            while True:
                conn.sendall(b"X-A: b\r\n")
                time.sleep(0.1)
        except OSError:
            pass
    threading.Thread(target=drip, daemon=True).start()
    t0 = time.time()
    got = T.post(T.settings({"MAHALAXMI_OS_URL": "http://127.0.0.1:%d/x" % s.getsockname()[1], "MAHALAXMI_OS_KEY": "k"}), b"{}", whole=1.0)
    check("is no answer after its time", got[0] == 0 and time.time() - t0 < 5, (got, time.time() - t0))


if __name__ == "__main__":
    S.bootstrap()
    for t in (test_off, test_message, test_200, test_again, test_refused, test_backlog, test_reads, test_stops, test_killed_and_two, test_server):
        t()
    print()
    if fails:
        print("%d FAILED" % len(fails))
        sys.exit(1)
    print("all ok")
