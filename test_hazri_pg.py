#!/usr/bin/env python3
"""The crew hazri on Postgres, which production runs.

Checks 4, 6, 10, 11 and 15 of test_hazri_server.py, again: the send window's SQL, the night closed under the writers'
advisory lock before the write that would move it, the LIKE reads of Close and of the month, and the revs a stored
night takes.

And the one thing only two processes show (review the-data-3): while one container stores nights, another's ordinary
write waits for the writers' lock, so no two rows share a rev. Without the lock the second write takes a rev a night
already holds, and a phone whose cursor passes it never receives one of the two (server-bugs D4).

It needs a Postgres on this machine it may create and drop a database on, and psycopg:

    GS_TEST_PG=postgresql://postgres@127.0.0.1:55432/postgres  <python with psycopg>  test_hazri_pg.py

Without them it does not run, prints "skipped" and why, and exits 0.
"""
import os
import subprocess
import sys
import tempfile
import time
import urllib.parse

HERE = os.path.dirname(os.path.abspath(__file__))
ADMIN = os.environ.get("GS_TEST_PG", "").strip()
CHECKS = (4, 6, 10, 11, 15)

CHILD = r'''
import os, sys
sys.path.insert(0, os.environ["GS_TEST_REPO"])
sys.dont_write_bytecode = True
import test_hazri_server as T
assert T.S._USE_PG, "not on Postgres"
T.run([int(n) for n in sys.argv[1:]])
sys.exit(1 if T.FAILS else 0)
'''

# seed | store | write, one process each. "store" stores the six nights 26 to 31 Dec, each build slowed by 0.1 s so that
# it holds the lock for most of a second; "write" starts 0.15 s after it and takes its rev as every write does.
RACE = r'''
import json, os, sys, time
sys.path.insert(0, os.environ["GS_TEST_REPO"])
sys.dont_write_bytecode = True
import test_hazri_server as T
S, R, HC = T.S, T.R, T.hazri_close
assert S._USE_PG, "not on Postgres"
T.quietly(S.bootstrap)
act = sys.argv[1]
if act == "seed":
    T.reset(T.EVENING, lists=())
    sys.exit(0)
T.NOW[0] = R.night_end("2026-12-31") + 4 * T.HOUR
if act == "store":
    real = HC.build_night
    HC.build_night = lambda src, night, now: (time.sleep(0.1), real(src, night, now))[1]
go = float(os.environ["GS_RACE_GO"])
while time.time() < go:
    time.sleep(0.001)
t0 = time.time()
if act == "store":
    S._hazri_close_now()
else:
    with S._lock:
        c = S.db()
        rev = S._base_rev(c)
        S._upsert_record(c, "gpsevents", "g-race", {"id": "g-race", "busId": "b1", "at": T.NOW[0]}, T.NOW[0], rev)
        c.commit()
        c.close()
print(json.dumps({"act": act, "ms": round((time.time() - t0) * 1000)}))
'''


def skipped(why):
    print("skipped: test_hazri_pg.py, %s. The crew hazri was not checked on Postgres." % why)
    sys.exit(0)


if not ADMIN:
    skipped("GS_TEST_PG is not set")
try:
    import psycopg
except ImportError:
    skipped("psycopg is not installed for %s" % sys.executable)
u = urllib.parse.urlparse(ADMIN)
if u.hostname not in ("127.0.0.1", "localhost", "::1"):
    skipped("GS_TEST_PG does not name this machine, and this test drops a database")
try:
    admin = psycopg.connect(ADMIN, autocommit=True, connect_timeout=5)
except Exception as e:
    skipped("no Postgres answered at GS_TEST_PG (%s)" % type(e).__name__)

name = "gs_test_hazri_%d" % os.getpid()
admin.execute('DROP DATABASE IF EXISTS "%s" WITH (FORCE)' % name)
admin.execute('CREATE DATABASE "%s"' % name)
try:
    with tempfile.TemporaryDirectory() as tmp:
        env = {k: v for k, v in os.environ.items() if k not in ("TURSO_URL", "TURSO_DATABASE_URL")}
        DATABASE_URL = urllib.parse.urlunparse(u._replace(path="/" + name))
        env.update(GS_TEST_REPO=HERE, GS_HAZRI_ON_PG="1", DB_PATH=os.path.join(tmp, "hazri.db"),
                   DATABASE_URL=DATABASE_URL)
        code = subprocess.run([sys.executable, "-W", "ignore", "-c", CHILD] + [str(n) for n in CHECKS],
                              env=env, cwd=tmp, timeout=300).returncode

        print("\n16. two containers at once: nights stored by one, an ordinary write by the other")
        race = [sys.executable, "-W", "ignore", "-c", RACE]
        subprocess.run(race + ["seed"], env=env, cwd=tmp, timeout=120, check=True)
        go = time.time() + 4
        kids = [subprocess.Popen(race + [act], env=dict(env, GS_RACE_GO=repr(go + lag)), cwd=tmp,
                                 stdout=subprocess.PIPE, text=True) for act, lag in (("store", 0), ("write", 0.15))]
        said = [k.communicate(timeout=120)[0].strip() for k in kids]
        with psycopg.connect(DATABASE_URL, connect_timeout=5) as db:
            rows, revs = db.execute("SELECT count(*), count(DISTINCT rev) FROM records").fetchone()
            nights = db.execute("SELECT count(*) FROM records WHERE store='hazri' AND id LIKE 'hn-%'").fetchone()[0]
            wrote = db.execute("SELECT count(*) FROM records WHERE id='g-race'").fetchone()[0]
        ok = rows == revs and nights == 6 and wrote == 1 and all(k.returncode == 0 for k in kids)
        print("  %s  16a six nights and the other write: %d rows, %d distinct revs  %s"
              % ("ok " if ok else "FAIL", rows, revs, " ".join(said)))
        code = code or (0 if ok else 1)
finally:
    admin.execute('DROP DATABASE IF EXISTS "%s" WITH (FORCE)' % name)
print("ok, hazri on Postgres" if code == 0 else "FAILED on Postgres")
sys.exit(code)
