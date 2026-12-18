#!/usr/bin/env python3
"""Every rev the server hands out is taken under one lock that all containers share.

The server-bugs report of 17 Dec, D4 (LIVE-ISSUES 3): each write read MAX(rev) under _lock, and _lock is
per process while production is several containers on one Postgres. Two containers writing at once gave
two rows the same rev, and a device that pulled in between moved its cursor past that rev and never
received the second row. Every write now gets its base rev from _base_rev(c), which on Postgres first
takes an advisory lock that is held until the transaction ends.

Checked here without a database: what _base_rev sends and in what order, that SQLite is left as it was,
and that nothing else in the server reads MAX(rev) to hand out a rev, so a write added later cannot get
round the lock by copying the old line. test_pg_live.py runs two containers on a real Postgres.

    /usr/bin/python3 test_revlock.py
"""
import ast
import os
import sqlite3
import sys
import tempfile
import types

HERE = os.path.dirname(os.path.abspath(__file__))
os.environ["DB_PATH"] = tempfile.mktemp(suffix=".db")
for _k in ("DATABASE_URL", "TURSO_URL", "TURSO_DATABASE_URL"):
    os.environ.pop(_k, None)
sys.path.insert(0, HERE)

import sync_server as S  # noqa: E402

FAILS = []


def check(label, cond, detail=""):
    print("  %s  %s" % ("ok " if cond else "FAIL", label))
    if not cond:
        if detail:
            print("        " + detail)
        FAILS.append(label)


base_rev = getattr(S, "_base_rev", None)

print("On Postgres: the lock first, then MAX(rev), in two statements")


class _Recorder(S._PgConn):
    """A _PgConn that records what it is sent and answers 41 to everything."""

    def __init__(self):
        self.sent = []

    def execute(self, sql, params=()):
        self.sent.append(sql)
        return types.SimpleNamespace(fetchone=lambda: (41,))


pg = _Recorder()
try:
    got = base_rev(pg) if base_rev else None
except Exception as e:
    got = e
check("it returns MAX(rev)", got == 41, "got %r" % (got,))
check("the first statement takes the advisory lock, and does nothing else",
      len(pg.sent) == 2 and pg.sent[0].startswith("SELECT pg_advisory_xact_lock(") and "MAX(" not in pg.sent[0],
      "sent %r" % pg.sent)
check("a transaction lock, released by the commit, not a session lock left on a pooled connection",
      bool(pg.sent) and "pg_advisory_xact_lock(" in pg.sent[0])
check("MAX(rev) is read in the statement after it", pg.sent[1:] == ["SELECT COALESCE(MAX(rev),0) FROM records"],
      "sent %r" % pg.sent)

print("\nOn SQLite: MAX(rev), and no lock statement")
lite = sqlite3.connect(":memory:")
lite.execute("CREATE TABLE records(store TEXT, id TEXT, data TEXT, updatedAt BIGINT, rev BIGINT)")
lite.execute("INSERT INTO records VALUES('buses', 'bus-A', '{}', 1, 7)")
try:
    got = base_rev(lite) if base_rev else None
except Exception as e:
    got = e
check("it returns MAX(rev)", got == 7, "got %r" % (got,))

print("\nNothing else in the server reads MAX(rev) to hand out a rev")
src = open(os.path.join(HERE, "sync_server.py")).read()
tree = ast.parse(src)
funcs = [(f.lineno, f.end_lineno, f.name) for f in ast.walk(tree) if isinstance(f, (ast.FunctionDef, ast.AsyncFunctionDef))]
readers = {}
for n in ast.walk(tree):
    if isinstance(n, ast.Constant) and isinstance(n.value, str):
        sql = n.value.upper()
        # The COUNT(*), MAX(rev) pairs are cache keys: they notice a change, they hand nothing out.
        if sql.lstrip().startswith("SELECT") and "MAX(REV)" in sql and "COUNT(" not in sql:
            inner = [f for f in funcs if f[0] <= n.lineno <= f[1]]
            name = min(inner, key=lambda f: f[1] - f[0])[2] if inner else "<module>"
            readers.setdefault(name, []).append(n.lineno)
check("only _base_rev, and pull() for the bound of its page", sorted(readers) == ["_base_rev", "pull"],
      "MAX(rev) is read in: %s" % ", ".join("%s (line %s)" % (k, ",".join(map(str, v))) for k, v in sorted(readers.items())))

print("\nRESULT: " + ("ALL PASS" if not FAILS else "%d FAILED -> %s" % (len(FAILS), FAILS)))
sys.exit(1 if FAILS else 0)
