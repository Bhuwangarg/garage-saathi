#!/usr/bin/env python3
"""What the crew hazri costs, on a fleet-sized fixture: 164 crew, 60 buses, 365 stored nights and their entries.

crew-hazri-contract.md §11 asks for these before the 70-night send window is called right: a crew manager's first
sync, the time to store one night, a gate check's push with and without the server's stamps, and what /pull does with
and without the window's SQL.

The fixture is made the way production makes it, one night at a time: that night's list, gate checks and marks, then
the server's own close stores it. It never touches anything but a fresh temporary file: the database variables are
dropped before sync_server is imported, and it stops if sync_server was imported already.

"work" is SQLite virtual-machine instructions, which does not move with load. "ms" is this machine's, named below, on
SQLite: Postgres over a network is another figure, and this does not measure it.

    python3 scripts/measure-hazri.py
"""
import contextlib
import io
import json
import os
import platform
import random
import statistics
import sys
import tempfile
import time

if "sync_server" in sys.modules:
    raise SystemExit("measure-hazri: sync_server is loaded already -- refusing to measure anything but its own temp file")
TMP = tempfile.mkdtemp(prefix="gs-hazri-")
os.environ["DB_PATH"] = os.path.join(TMP, "hazri.db")
for _k in ("DATABASE_URL", "TURSO_URL", "TURSO_DATABASE_URL", "TURSO_AUTH_TOKEN", "HAZRI_HISTORY_DAYS"):
    os.environ.pop(_k, None)
NIGHTS, CREW, BUSES, RUNS = 365, 164, 60, 9
FIRST = "2025-12-27"
os.environ["HAZRI_FIRST_NIGHT"] = FIRST
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
import hazri_rules as R  # noqa: E402
import sync_server as S  # noqa: E402

HOUR = 3600000
NOW = [R.night_start(FIRST)]
S.now_ms = lambda: NOW[0]
S._gate_alert = lambda check_: None
SUP = {"id": "u-sup", "name": "Test Sup", "role": "supervisor"}
CM = {"id": "u-cm", "name": "Test Cm", "role": "crewmanager"}
ITEMS = {k: ({"ok": True, "photo": "/uploads/%032d.jpg" % 0} if ph else {"ok": True}) for k, ph in S.GATE_ITEMS}


def rows_in(c, rows, at):
    rev = c.execute("SELECT COALESCE(MAX(rev),0) FROM records").fetchone()[0]
    out = []
    for store, rec in rows:
        rev += 1
        out.append((store, rec["id"], json.dumps(dict(rec, updatedAt=at)), at, rev))
    c.executemany("INSERT INTO records(store,id,data,updatedAt,rev) VALUES(?,?,?,?,?)", out)


def crew_bank():
    crew = []
    for i in range(CREW):
        bus = i // 2 if i < BUSES * 2 else (i - BUSES * 2 if i - BUSES * 2 < BUSES else None)
        con = BUSES * 2 <= i < BUSES * 3
        crew.append({"id": "d-%03d" % i, "name": "Test Person %03d" % i, "crewRole": "conductor" if con else "driver",
                     "busId": None if bus is None else "b-%02d" % bus, "status": "active",
                     "phone": "9000000001", "address": "x" * 80})
    return crew


def build():
    rnd = random.Random(7)
    S.db().close()
    crew = crew_bank()
    with S._lock:
        c = S.db()
        rows_in(c, [("drivers", d) for d in crew] +
                [("buses", {"id": "b-%02d" % i, "regNo": "RJ14AA%04d" % i}) for i in range(BUSES)], NOW[0])
        c.commit()
        c.close()
    entries = 0
    for n in range(NIGHTS):
        night = R.add_nights(FIRST, n)
        start = R.night_start(night)
        at = start + 15 * HOUR
        running = rnd.sample(range(BUSES), 52)
        rows = [("nightlist", {"id": "nl-" + night, "date": night,
                               "buses": {"b-%02d" % b: {"running": True, "at": at, "by": "u-sup"} for b in running}})]
        for b in running[:46]:
            rows.append(("gatechecks", {"id": "g-%s-%02d" % (night, b), "busId": "b-%02d" % b, "night": night,
                                        "status": "released", "startedAt": at, "boardAt": at, "items": ITEMS,
                                        "board": {"d1": "d-%03d" % (2 * b), "d2": "d-%03d" % (2 * b + 1),
                                                  "con": "d-%03d" % (2 * BUSES + b), "over": []}}))
        for k, who in enumerate(rnd.sample(range(CREW), rnd.randint(6, 20))):
            rows.append(("hazri", {"id": "hz-%s-m%03d" % (night, k), "night": night, "crewId": "d-%03d" % who,
                                   "mark": rnd.choice(("off", "leave", "absent")), "busId": None, "seat": None,
                                   "until": None, "reason": None, "item": None, "answer": None, "buses": None,
                                   "over": [], "via": "night", "madeAt": at, "receivedAt": at, "by": "u-cm",
                                   "byRole": "crewmanager", "byName": "Test Cm", "at": start}))
            entries += 1
        NOW[0] = at
        with S._lock:
            c = S.db()
            rows_in(c, rows, at)
            c.commit()
            c.close()
        NOW[0] = R.night_end(night) + 60000
        S._hazri_close_now()
    return night, entries


def first_sync(days):
    S.HAZRI_HISTORY_DAYS = days
    since, pages, size, hazri, records = 0, 0, 0, 0, 0
    while True:
        r = S.pull(since, actor=CM)
        pages += 1
        size += len(json.dumps(r))
        records += len(r["records"])
        hazri += sum(len(json.dumps(x)) for x in r["records"] if x["store"] == "hazri")
        since = r["maxRev"]
        if not r["more"]:
            return pages, size, hazri, records, since


@contextlib.contextmanager
def counted():
    """The SQLite instructions run while inside, on every connection opened there."""
    work, real = [0], S._connect

    def tick():
        work[0] += 1
        return 0

    def connect():
        c = real()
        c.set_progress_handler(tick, 1)
        return c
    S._connect = connect
    try:
        yield work
    finally:
        S._connect = real


def timed(fn, before=lambda i: None):
    out = []
    for i in range(RUNS):
        before(i)
        t = time.perf_counter()
        fn(i)
        out.append((time.perf_counter() - t) * 1000)
    return "median %.1f ms, fastest %.1f ms of %d" % (statistics.median(out), min(out), RUNS)


def machine():
    try:
        with open("/proc/cpuinfo") as f:
            cpu = next(ln.split(":", 1)[1].strip() for ln in f if ln.startswith("model name"))
    except (OSError, StopIteration):
        cpu = platform.processor() or "cpu not named"
    return "%s, %d cores, %s, Python %s, SQLite" % (cpu, os.cpu_count(), platform.platform(), platform.python_version())


def main():
    t = time.time()
    last, entries = build()
    hn = [len(d) for d, in S.db().execute("SELECT data FROM records WHERE id LIKE 'hn-%'").fetchall()]
    print("machine : %s" % machine())
    print("fixture : %d crew, %d buses, %d stored nights (%d bytes each, median), %d entries, built in %.0f s"
          % (CREW, BUSES, len(hn), statistics.median(hn), entries, time.time() - t))
    assert len(hn) == NIGHTS, "the fixture did not store every night"

    print("\nA crew manager's first sync")
    for days in (70, 365):
        pages, size, hazri, records, _ = first_sync(days)
        print("  window %3d nights: %d page(s), %d records, %d bytes, of which hazri %d" % (days, pages, records, size, hazri))
    S.HAZRI_HISTORY_DAYS = 70

    print("\nStoring one night (the newest, with a year behind it)")

    def unstore(_):
        with S._lock:
            c = S.db()
            c.execute("DELETE FROM records WHERE store='hazri' AND id=?", ("hn-" + last,))
            c.commit()
            c.close()
        S._hazri_memo = S.hazri_close.Memo()
    print("  %s" % timed(lambda i: S._hazri_close_now(), unstore))

    print("\nA gate check's push")
    NOW[0] = R.night_end(last) + 15 * HOUR
    S._hazri_close_now()

    def push(tag):
        def go(i):
            rid = "p-%s-%d" % (tag, i)
            with contextlib.redirect_stdout(io.StringIO()):
                r = S.push([{"store": "gatechecks", "id": rid, "updatedAt": NOW[0],
                             "data": {"id": rid, "busId": "b-00", "driverId": "d-000", "status": "open",
                                      "startedAt": NOW[0], "items": {}}}], SUP)
            assert r["applied"] == 1 and not r["refused"], r
        return go
    stamp, rows = S.hazri_close.stamp_gate, S._store_rows
    S.hazri_close.stamp_gate = lambda *a: None
    S._store_rows = lambda c, store, *a, **k: {} if store == "drivers" else rows(c, store, *a, **k)
    try:
        print("  without the stamps: %s" % timed(push("before")))
    finally:
        S.hazri_close.stamp_gate, S._store_rows = stamp, rows
    print("  with them         : %s" % timed(push("after")))

    print("\n/pull for the crew manager, work (SQLite instructions)")
    real = R.kept_sql
    top = first_sync(70)[4]
    for label, sql in (("with the window's SQL", real), ("without it           ", lambda now, days: ("1=1", []))):
        R.kept_sql = sql
        try:
            with counted() as drain:
                pages = first_sync(70)[0]
            with counted() as poll:
                S.pull(top, actor=CM)
        finally:
            R.kept_sql = real
        print("  %s: first sync %d in %d page(s); nothing-new poll %d" % (label, drain[0], pages, poll[0]))


if __name__ == "__main__":
    try:
        main()
    finally:
        for f in os.listdir(TMP):
            os.unlink(os.path.join(TMP, f))
        os.rmdir(TMP)
