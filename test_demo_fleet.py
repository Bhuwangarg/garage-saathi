#!/usr/bin/env python3
"""The throwaway preview's invented fleet (demo_fleet.py) seeds only behind its three locks.

DEMO_FLEET=1, ENABLE_DEMO_SEED=1 and a local SQLite file; never into a database that already holds records.

    /usr/bin/python3 test_demo_fleet.py
"""
import os, sys, tempfile

os.environ["DB_PATH"] = tempfile.mktemp(suffix=".db")
os.environ["ENABLE_DEMO_SEED"] = "1"
os.environ.pop("DEMO_FLEET", None)
for k in ("DATABASE_URL", "TURSO_URL", "TURSO_DATABASE_URL"):
    os.environ.pop(k, None)
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import sync_server as S  # noqa: E402
import demo_fleet  # noqa: E402

fails = []


def check(name, cond):
    print(("  ok  " if cond else " FAIL ") + name)
    if not cond:
        fails.append(name)


def count():
    c = S.db()
    try:
        return c.execute("SELECT COUNT(*) FROM records WHERE store<>'users'").fetchone()[0]
    finally:
        c.close()


S.bootstrap()
check("without DEMO_FLEET the demo server seeds no fleet", count() == 0)

os.environ["DEMO_FLEET"] = "1"
S._USE_PG = True
r = demo_fleet.seed(S)
S._USE_PG = False
check("with Postgres configured it does nothing", r == 0 and count() == 0)
S._USE_TURSO = True
r = demo_fleet.seed(S)
S._USE_TURSO = False
check("with Turso configured it does nothing", r == 0 and count() == 0)
S.ENABLE_DEMO_SEED = False
check("without ENABLE_DEMO_SEED it does nothing", demo_fleet.seed(S) == 0 and count() == 0)
S.ENABLE_DEMO_SEED = True

n = demo_fleet.seed(S)
check("behind all three locks it seeds the fleet (%d records)" % n, n > 1000 and count() > 1000)
before = count()
check("a database that already holds records is left alone", demo_fleet.seed(S) == 0 and count() == before)

if fails:
    print("%d failed" % len(fails))
    sys.exit(1)
print("all passed")
