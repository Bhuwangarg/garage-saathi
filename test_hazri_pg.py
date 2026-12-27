#!/usr/bin/env python3
"""The crew hazri on Postgres, which production runs.

Checks 4, 6, 10 and 11 of test_hazri_server.py, again: the send window's SQL, the night closed under the writers'
advisory lock before the write that would move it, and the LIKE reads of Close and of the month.

It needs a Postgres on this machine it may create and drop a database on, and psycopg:

    GS_TEST_PG=postgresql://postgres@127.0.0.1:55432/postgres  <python with psycopg>  test_hazri_pg.py

Without them it does not run, prints "skipped" and why, and exits 0.
"""
import os
import subprocess
import sys
import tempfile
import urllib.parse

HERE = os.path.dirname(os.path.abspath(__file__))
ADMIN = os.environ.get("GS_TEST_PG", "").strip()
CHECKS = (4, 6, 10, 11)

CHILD = r'''
import os, sys
sys.path.insert(0, os.environ["GS_TEST_REPO"])
sys.dont_write_bytecode = True
import test_hazri_server as T
assert T.S._USE_PG, "not on Postgres"
T.run([int(n) for n in sys.argv[1:]])
sys.exit(1 if T.FAILS else 0)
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
        env.update(GS_TEST_REPO=HERE, GS_HAZRI_ON_PG="1", DB_PATH=os.path.join(tmp, "hazri.db"),
                   DATABASE_URL=urllib.parse.urlunparse(u._replace(path="/" + name)))
        code = subprocess.run([sys.executable, "-W", "ignore", "-c", CHILD] + [str(n) for n in CHECKS],
                              env=env, cwd=tmp, timeout=300).returncode
finally:
    admin.execute('DROP DATABASE IF EXISTS "%s" WITH (FORCE)' % name)
print("ok, hazri on Postgres" if code == 0 else "FAILED on Postgres")
sys.exit(code)
