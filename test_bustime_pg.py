#!/usr/bin/env python3
"""Bus timing gives the same answers on Postgres, which production runs, as on SQLite, which every other check of it runs.

The same small fleet and the same six scheduler runs, once on each: what Now, Day, Fix and the daily mail say, and what
the bt_ tables hold, must be equal. Then the server's own /bus/tick, /bus/now, /bus/day and /bus/fix answer on Postgres.

It needs what test_pg_live.py needs, a Postgres on this machine it may create and drop a database on, and psycopg:

    GS_TEST_PG=postgresql://postgres@127.0.0.1:55432/postgres  <python with psycopg>  test_bustime_pg.py

Without them it does not run, and says so.
"""
import json
import os
import subprocess
import sys
import tempfile
import urllib.parse

HERE = os.path.dirname(os.path.abspath(__file__))
ADMIN = os.environ.get("GS_TEST_PG", "").strip()

CHILD = r'''
import json, os, sys
sys.path.insert(0, os.environ["GS_TEST_REPO"])
sys.dont_write_bytecode = True
import sync_server as S
import bustime_store as B
import bustime_jobs as J
D = ("2026-12-10", "2026-12-11", "2026-12-12")
c = S.db()
rows, meta = [], {}
for i in range(9):
    dep = i * 160
    for k in range(6 + i):
        m = dep + k * 55
        rows.append({"service_id": "P%d" % i, "route": "Alpha → Town%d" % i, "seq": k, "stop": "P%d: stop %d" % (i, k),
                     "lat": 26.0 + i * 0.2 + k * 0.4, "lng": 75.0, "time": "%02d:%02d" % (m // 60 % 24, m % 60), "day": m // 1440,
                     "kind": "dropping" if k > 3 else "boarding"})
    meta["P%d" % i] = {"origin": "Alpha", "dest": "Town%d" % i, "start": "%02d:%02d" % (dep // 60, dep % 60)}
B.import_schedule(c, rows, meta=meta)
for d in D:
    for i in range(7):                       # P7 and P8 have no bus known
        reg = "RJ14PA%d" % (3000 + i)
        B.set_assignment(c, d, "P%d" % i, reg, "office")
        if i == 5:
            continue                         # P5's bus sends no position
        dep = B.ist_ms(d, meta["P%d" % i]["start"]) + (i * 7 - 3) * 60000
        B.add_pings(c, reg, [(dep + t * 120000, 26.0 + i * 0.2 + t * 0.4 * 2 / 55, 75.0, 40) for t in range(-10, 330)])
rb = {"rb%d" % i: {"origin": "Alpha", "dest": "Town%d" % i, "startTime": meta["P%d" % i]["start"], "serviceNo": "MT%d" % i} for i in range(9)}
gates = {"g1": {"serviceId": "rb7", "regNo": "RJ14 PA 3999", "startedAt": B.ist_ms(D[1], meta["P7"]["start"]) - 1800000}}
S_ROWS = {"gatechecks": gates, "rbassign": {}, "rbservices": rb}
out = {}
for n, (d, t) in enumerate((("2026-12-10", "09:30"), ("2026-12-11", "02:00"), ("2026-12-11", "09:20"), ("2026-12-12", "14:30"),
                            ("2026-12-13", "08:00"), ("2026-12-14", "23:50"))):
    now = B.ist_ms(d, t)
    if n == 2:
        B.set_service_map(c, "rb7", "P7", confirmed=True)
        c.execute("DELETE FROM bt_stops WHERE service_id='P2' AND seq=5"); c.commit()
    out["tick %d" % n] = J.tick(c, now, S_ROWS, mailer=None, env={"BUS_PING_DAYS": "9"}, defer_mail=True)
    out["now %d" % n] = J.now_board(c, now)
    out["day %d" % n] = [J.day_report(c, x, now) for x in D]
    out["fix %d" % n] = J.fix_report(c, d, now, rbservices=rb)
    out["mail %d" % n] = J.build_mail(c, D[0], now)
for t, cols, order in (("bt_stop_events", ",".join(B.EVENT_COLS), "date,service_id,seq"), ("bt_trip_state", "date,service_id,data,updated", "date,service_id"),
                       ("bt_assignments", "date,service_id,reg,source", "date,service_id"), ("bt_service_map", "rb_id,its_id,confirmed", "rb_id")):
    out[t] = [list(r) for r in c.execute("SELECT %s FROM %s ORDER BY %s" % (cols, t, order)).fetchall()]
c.close()
out["routes"] = [S.bus_tick()[0]] + [S.bus_read(p, {})[0] for p in ("/bus/now", "/bus/day", "/bus/fix")]
print("ANSWERS " + json.dumps(out, sort_keys=True))
'''


def not_run(why):
    print("=" * 78)
    print("test_bustime_pg.py DID NOT RUN: %s" % why)
    print("Bus timing was not checked on Postgres; test_bustime_*.py cover it on SQLite.")
    print("=" * 78)
    sys.exit(0)


def answers(url=None):
    env = {k: v for k, v in os.environ.items() if k not in ("DATABASE_URL", "TURSO_URL", "TURSO_DATABASE_URL", "BUS_REPORT_TO")}
    env["GS_TEST_REPO"] = HERE
    with tempfile.TemporaryDirectory() as tmp:
        env["DB_PATH"] = os.path.join(tmp, "bus.db")
        if url:
            env["DATABASE_URL"] = url
        p = subprocess.run([sys.executable, "-W", "ignore", "-c", CHILD], env=env, cwd=tmp, capture_output=True, text=True, timeout=120)
    line = next((ln for ln in p.stdout.splitlines() if ln.startswith("ANSWERS ")), None)
    if line is None:
        print(p.stdout[-1500:] + p.stderr[-3000:])
        sys.exit("FAIL  bus timing did not finish on %s" % ("Postgres" if url else "SQLite"))
    # -0.0, which Postgres keeps and SQLite does not, reads as the same minute late.
    return json.loads(line[len("ANSWERS "):], parse_float=lambda s: float(s) + 0.0)


if not ADMIN:
    not_run("GS_TEST_PG is not set (a scratch Postgres this test may create and drop a database on)")
try:
    import psycopg
except ImportError:
    not_run("psycopg is not installed for %s" % sys.executable)
u = urllib.parse.urlparse(ADMIN)
if u.hostname not in ("127.0.0.1", "localhost", "::1"):
    not_run("GS_TEST_PG points at %r; this test drops a database, so it only runs on this machine" % u.hostname)
try:
    admin = psycopg.connect(ADMIN, autocommit=True, connect_timeout=5)
except Exception as e:
    not_run("no Postgres answered at GS_TEST_PG (%s)" % type(e).__name__)

name = "gs_test_bus_%d" % os.getpid()
admin.execute('DROP DATABASE IF EXISTS "%s" WITH (FORCE)' % name)
admin.execute('CREATE DATABASE "%s"' % name)
try:
    lite, pg = answers(), answers(urllib.parse.urlunparse(u._replace(path="/" + name)))
finally:
    admin.execute('DROP DATABASE IF EXISTS "%s" WITH (FORCE)' % name)

fails = []
for k in sorted(lite):
    ok = lite[k] == pg.get(k)
    print(("  ok  " if ok else " FAIL ") + "%s is the same on both" % k)
    if not ok:
        fails.append(k)
states = {t["state"] for n in range(6) for d in lite["day %d" % n] for t in d["trips"]}
for label, cond in (("the run had every kind of trip in it (%s)" % ", ".join(sorted(states)),
                     {"done", "late", "nobus", "nogps", "before"} <= states),
                    ("and stops late day after day, legs that run long, and a match to confirm",
                     bool(lite["fix 5"]["stops"] and lite["fix 5"]["legs"] and lite["fix 5"]["matches"])),
                    ("the server's own routes answer 200 on Postgres", pg["routes"] == [200] * 4)):
    print(("  ok  " if cond else " FAIL ") + label)
    if not cond:
        fails.append(label)
print()
if fails:
    sys.exit("%d FAILED" % len(fails))
print("all ok")
