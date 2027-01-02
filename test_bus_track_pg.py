#!/usr/bin/env python3
"""test_bus_track.py once more, on Postgres, which production runs: the same checks, and four processes at once.

It needs what test_pg_live.py needs, a Postgres on this machine it may create and drop a database on, and psycopg:

    GS_TEST_PG=postgresql://postgres@127.0.0.1:55432/postgres  <python with psycopg>  test_bus_track_pg.py

Without them it does not run, and says so.
"""
import os
import subprocess
import sys
import urllib.parse

HERE = os.path.dirname(os.path.abspath(__file__))
ADMIN = os.environ.get("GS_TEST_PG", "").strip()


def not_run(why):
    print("=" * 78)
    print("test_bus_track_pg.py DID NOT RUN: %s" % why)
    print("The sender to Mahalaxmi OS was not checked on Postgres; test_bus_track.py covers it on SQLite.")
    print("=" * 78)
    sys.exit(0)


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

name = "gs_test_bus_track_%d" % os.getpid()
admin.execute('DROP DATABASE IF EXISTS "%s" WITH (FORCE)' % name)
admin.execute('CREATE DATABASE "%s"' % name)
try:
    done = subprocess.run([sys.executable, "-W", "ignore", os.path.join(HERE, "test_bus_track.py")],
                          env=dict(os.environ, GS_BUS_TRACK_PG=urllib.parse.urlunparse(u._replace(path="/" + name)))).returncode
finally:
    admin.execute('DROP DATABASE IF EXISTS "%s" WITH (FORCE)' % name)
sys.exit(done)
