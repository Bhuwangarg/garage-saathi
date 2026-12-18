#!/usr/bin/env python3
"""A driver's stop arrival is checked for a duplicate without reading every arrival ever logged.

The server-bugs report of 17 Dec, P1. A stop arrival is punctuality evidence, so a driver may log a
stop once per bus per day, and push() refuses a second one. To find it, the write guard read every
row of `triplog` and parsed each one, inside push()'s lock, on every arrival a v1 driver phone sent.
On the fleet fixture (12,000 arrivals) that cost about 22 ms a push while every other push and pull
on the process waited, and the store grows by about 55,000 rows a year and is never pruned.

What must hold:
  - the rule itself is unchanged: the same bus, stop and day is refused; another stop, another day,
    another bus, or an arrival that was deleted, is not;
  - the guard reads the arrivals stamped from two days before the new arrival's day (never later
    than two days before now), not the whole store;
  - an arrival that window would miss is still found when it can match: one logged just after
    midnight in India (stamped the previous day in UTC), one for a day long past that a phone sends
    late, one from a phone whose clock runs days ahead (its stamp is clamped to the server's clock),
    one whose day is not written as a date, and one stored with no stamp at all.

Drives push() against a throwaway SQLite file. test_pg_live.py runs the same rule on Postgres.

    /usr/bin/python3 test_triplog_guard.py
"""
import json
import os
import random
import sqlite3
import sys
import tempfile
import time

os.environ["DB_PATH"] = tempfile.mktemp(suffix=".db")
os.environ.pop("ENABLE_DEMO_SEED", None)
for _k in ("DATABASE_URL", "TURSO_URL", "TURSO_DATABASE_URL"):
    os.environ.pop(_k, None)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import sync_server as S  # noqa: E402

FAILS = []
OWNER = {"id": "u-own", "role": "owner"}
DRV = {"id": "u-d1", "role": "driver"}
DRV2 = {"id": "u-d2", "role": "driver"}
DAY_MS = 86400000
IST_MS = 330 * 60000        # the fleet runs in India, UTC+5:30, and a phone writes its own local date


def check(label, cond, detail=""):
    print("  %s  %s" % ("ok " if cond else "FAIL", label))
    if not cond:
        if detail:
            print("        " + detail)
        FAILS.append(label)


def push(actor, rid, data, upd=None):
    return S.push([{"store": "triplog", "id": rid, "updatedAt": S.now_ms() if upd is None else upd,
                    "data": dict(data, id=rid)}], actor)


def applied(res):
    return res["applied"] == 1 and not res["refused"]


def refused_as_logged(res):
    return res["applied"] == 0 and [r["reason"] for r in res["refused"]] == ["this stop is already logged for today"]


def key(ms):
    """The `day` a phone in India writes for the moment `ms`, as app.js todayKey() does."""
    return time.strftime("%Y-%m-%d", time.gmtime((ms + IST_MS) / 1000))


def seed(rows):
    """Store arrivals as earlier pushes left them: (id, data, updatedAt), written straight to the table."""
    c = sqlite3.connect(os.environ["DB_PATH"])
    rev = c.execute("SELECT COALESCE(MAX(rev),0) FROM records").fetchone()[0]
    c.executemany("INSERT INTO records(store,id,data,updatedAt,rev) VALUES('triplog',?,?,?,?)",
                  [(rid, json.dumps(dict(d, id=rid)), upd, rev + 1 + n) for n, (rid, d, upd) in enumerate(rows)])
    c.commit()
    c.close()


class Fetched:
    def __init__(self, rows):
        self.rows = rows

    def fetchall(self):
        return list(self.rows)

    def fetchone(self):
        return self.rows[0] if self.rows else None

    def __iter__(self):
        return iter(self.rows)


class Counting:
    """The connection the write guard is handed, counting the arrivals its statements hand back."""

    def __init__(self, c):
        self.c, self.rows = c, 0

    def execute(self, sql, params=()):
        cur = self.c.execute(sql, params)
        if "triplog" in sql or "triplog" in [str(p) for p in params]:
            got = cur.fetchall()
            self.rows += len(got)
            return Fetched(got)
        return cur

    def __getattr__(self, name):
        return getattr(self.c, name)


READ = []                   # arrivals each triplog guard call read, newest last
_real_guard = S._guard_write


def counting_guard(store, rid, data, actor, existing, c=None):
    cc = Counting(c) if c is not None else None
    try:
        return _real_guard(store, rid, data, actor, existing, cc)
    finally:
        if store == "triplog" and cc is not None:
            READ.append(cc.rows)


def main():
    S.bootstrap()
    S.push([{"store": "drivers", "id": "crew-d1", "updatedAt": S.now_ms(),
             "data": {"id": "crew-d1", "name": "D1", "userId": "u-d1", "busId": "b1", "status": "active"}},
            {"store": "drivers", "id": "crew-d2", "updatedAt": S.now_ms(),
             "data": {"id": "crew-d2", "name": "D2", "userId": "u-d2", "busId": "b2", "status": "active"}}], OWNER)
    S._guard_write = counting_guard

    now = S.now_ms()
    mid = now - now % DAY_MS            # UTC midnight today, never later than now
    today = time.strftime("%Y-%m-%d", time.gmtime(now / 1000))
    rnd = random.Random(7)

    # Three thousand arrivals from 10 to 40 days ago, each stamped when its phone logged it, and
    # twenty from the last day, on buses this test's drivers do not drive.
    old = []
    for n in range(3000):
        at = now - 10 * DAY_MS - rnd.randrange(30 * DAY_MS)
        old.append(("tl-old-%d" % n, {"busId": "b%d" % rnd.randrange(5, 40), "stopId": "s%d" % rnd.randrange(30),
                                      "day": key(at), "at": at}, at))
    recent = []
    for n in range(20):
        at = now - rnd.randrange(DAY_MS)
        recent.append(("tl-new-%d" % n, {"busId": "b%d" % rnd.randrange(5, 40), "stopId": "s%d" % rnd.randrange(30),
                                         "day": key(at), "at": at}, at))
    seed(old + recent)

    print("The rule")
    arrival = {"routeId": "r1", "busId": "b1", "stopId": "s1", "day": today, "at": now}
    READ.clear()
    check("a driver logs their own bus's stop", applied(push(DRV, "tl-1", arrival)))
    check("...and the guard read the arrivals of the last days, not all %d in the store (it read %s)"
          % (len(old) + len(recent), READ), len(READ) == 1 and READ[0] <= len(recent))
    check("the same stop on the same day is refused", refused_as_logged(push(DRV, "tl-2", arrival)))
    check("another stop the same day is not", applied(push(DRV, "tl-3", dict(arrival, stopId="s2"))))
    check("the same stop on another day is not",
          applied(push(DRV, "tl-4", dict(arrival, day=time.strftime("%Y-%m-%d", time.gmtime((mid - DAY_MS) / 1000))))))
    check("the same stop and day on another bus is not", applied(push(DRV2, "tl-5", dict(arrival, busId="b2"))))
    seed([("tl-gone", dict(arrival, stopId="s3", _deleted=True), now - 3600000)])
    check("an arrival that was deleted does not hold the stop", applied(push(DRV, "tl-6", dict(arrival, stopId="s3"))))

    print("\nArrivals the window must still find")
    # 00:10 in India is 18:40 the evening before in UTC: stamped before the UTC midnight of its day.
    seed([("tl-ist", dict(arrival, stopId="s4", at=mid - IST_MS + 600000), mid - IST_MS + 600000)])
    check("one logged just after midnight in India, stamped the previous day in UTC",
          refused_as_logged(push(DRV, "tl-7", dict(arrival, stopId="s4"))))
    back = mid - 10 * DAY_MS
    seed([("tl-late", dict(arrival, stopId="s5", day=key(back + 9 * 3600000), at=back + 9 * 3600000),
           back + 9 * 3600000)])
    check("one for a day ten days back, when a phone sends that day's arrivals only now",
          refused_as_logged(push(DRV, "tl-8", dict(arrival, stopId="s5", day=key(back + 9 * 3600000)))))
    ahead = time.strftime("%Y-%m-%d", time.gmtime((mid + 3 * DAY_MS) / 1000))
    first = push(DRV, "tl-9", dict(arrival, stopId="s6", day=ahead), upd=now + 3 * DAY_MS)
    check("a phone whose clock runs three days ahead logs a stop, its stamp clamped to the server's",
          applied(first) and S.now_ms() - DAY_MS < _stamp_of("tl-9") <= S.now_ms())
    check("...and its second arrival for that day is refused",
          refused_as_logged(push(DRV, "tl-10", dict(arrival, stopId="s6", day=ahead), upd=now + 3 * DAY_MS)))
    month = mid - 30 * DAY_MS + 9 * 3600000
    odd = time.strftime("%d/%m/%Y", time.gmtime(month / 1000))
    seed([("tl-odd", dict(arrival, stopId="s7", day=odd, at=month), month),
          ("tl-noday", {"routeId": "r1", "busId": "b1", "stopId": "s8", "at": month}, month)])
    check("one whose day is not written as a date (%s), a month old" % odd,
          refused_as_logged(push(DRV, "tl-11", dict(arrival, stopId="s7", day=odd))))
    check("one with no day at all, a month old",
          refused_as_logged(push(DRV, "tl-12", {"routeId": "r1", "busId": "b1", "stopId": "s8", "at": now})))
    check("one whose day is no real date (2026-02-31): the first is taken and the second refused",
          applied(push(DRV, "tl-15", dict(arrival, stopId="s11", day="2026-02-31")))
          and refused_as_logged(push(DRV, "tl-16", dict(arrival, stopId="s11", day="2026-02-31"))))
    seed([("tl-zero", dict(arrival, stopId="s9"), 0), ("tl-null", dict(arrival, stopId="s10"), None)])
    check("one stored with a stamp of 0", refused_as_logged(push(DRV, "tl-13", dict(arrival, stopId="s9"))))
    check("one stored with no stamp at all", refused_as_logged(push(DRV, "tl-14", dict(arrival, stopId="s10"))))

    S._guard_write = _real_guard
    print("\nRESULT: " + ("ALL PASS" if not FAILS else "%d FAILED -> %s" % (len(FAILS), FAILS)))
    return 1 if FAILS else 0


def _stamp_of(rid):
    c = sqlite3.connect(os.environ["DB_PATH"])
    row = c.execute("SELECT updatedAt FROM records WHERE store='triplog' AND id=?", (rid,)).fetchone()
    c.close()
    return row[0] if row else -1


if __name__ == "__main__":
    sys.exit(main())
