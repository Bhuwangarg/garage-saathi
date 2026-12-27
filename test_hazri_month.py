#!/usr/bin/env python3
"""Closing a month of the crew hazri: no server, no database.

crew-hazri-contract.md §3.3, §10.1 and §10.2. The stored nights are made by hazri_rules.propose_night, so the items
and marks closed here are ones the rules really raise. A closed month is never reopened, so what this holds is that
nothing closes early, over a missing night or over an open item, and that the totals are the marks as they stand.

    python3 test_hazri_month.py
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import hazri_month as M  # noqa: E402
import hazri_rules as R  # noqa: E402

fails = []


def check(name, ok, detail=""):
    print(("  ok   " if ok else "  FAIL ") + name + ("" if ok else "  %s" % (detail,)))
    if not ok:
        fails.append(name)


def eq(name, got, want):
    check(name, got == want, "wanted %r, got %r" % (want, got))


OWNER = {"id": "u-owner", "role": "owner", "name": "Test Owner"}
# 1 January 2027, 06:00 IST: the night of 31 December ends
SIX = 1798763400000
LATER = SIX + 3600000


def man(cid, bus, slot):
    return {"id": cid, "name": "Test " + cid, "crewRole": "driver", "busId": bus, "driverSlot": slot}


# A bus with a third driver raises exactly one item (`over:<id>`), so a night has one item for each bus named here.
def night(date, thirds=()):
    crew = [man("a", "b1", 1), man("b", "b1", 2), man("d", "b2", 1), man("e", "b2", 2)]
    crew += [man("x-" + bus, bus, None) for bus in thirds]
    buses = [{"id": "b1", "regNo": "XX00AB0001"}, {"id": "b2", "regNo": "XX00AB0002"}]
    ticks = {b["id"]: {"running": True, "at": R.night_start(date)} for b in buses}
    rec = R.propose_night({"night": date, "ended": True, "at": R.night_end(date), "crew": crew, "logins": {},
                           "buses": buses, "list": {"buses": ticks}, "checks": [], "entries": []})
    rec.update(id="hn-" + date, entries=[], storedAt=R.night_end(date))
    return rec


def month(first="2026-12-01", thirds=None):
    thirds = thirds or {}
    return {d: night(d, thirds.get(d, ())) for d in M.month_nights("2026-12", first)}


def entry(date, n, crew_id, mark, **more):
    e = {"id": "hz-%s-t%03d" % (date, n), "night": date, "crewId": crew_id, "mark": mark, "over": [],
         "madeAt": R.night_end(date) + n, "receivedAt": R.night_end(date) + n}
    e.update(more)
    return e


def close(nights, entries=None, now=LATER, first="2026-12-01", existing=None, ym="2026-12"):
    return M.close_month(ym, now, first, nights, entries or {}, existing, OWNER)


# ---- the month's own shape ----
eq("last_night: December", M.last_night("2026-12"), "2026-12-31")
eq("last_night: a leap February", M.last_night("2028-02"), "2028-02-29")
eq("month_nights: from the first night", M.month_nights("2026-12", "2026-12-30"), ["2026-12-30", "2026-12-31"])
eq("month_nights: a first night in an earlier month", len(M.month_nights("2026-12", "2026-11-15")), 31)
eq("month_nights: wholly before the first night", M.month_nights("2026-11", "2026-12-01"), [])
eq("month_ranges", M.month_ranges("2026-12"), ("hn-2026-12-%", "hz-2026-12-%", "hm-2026-12"))

# ---- 1. not before the last night ends ----
full = month()
code, body, rec = close(full, now=SIX - 1)
eq("1: not_ended at 1 Jan 05:59:59.999 IST", (code, body, rec), (409, {"error": "not_ended"}, None))
eq("1: closable at 06:00", close(full, now=SIX)[0], 200)

# ---- 2. every night stored ----
gap = dict(full)
del gap["2026-12-14"]
eq("2: a night with no hn- is not_stored", close(gap)[:2], (409, {"error": "not_stored"}))
eq("2: a night given as None is not_stored", close(dict(full, **{"2026-12-31": None}))[0], 409)
eq("2: a month wholly before the first night is not_stored",
   close({}, first="2027-01-01")[:2], (409, {"error": "not_stored"}))
code, body, rec = close(month("2026-12-20"), first="2026-12-20")
eq("2: a month begun part way closes from the first night",
   (code, rec and rec["nights"]), (200, ["2026-12-20", "2026-12-31"]))
eq("2: and counts only those nights", rec["people"]["a"], {"duty": 12, "off": 0, "leave": 0, "absent": 0})

# ---- 3. open items ----
busy = month(thirds={"2026-12-03": ("b1",), "2026-12-09": ("b1", "b2")})
waiting = {"2026-12-05": [entry("2026-12-05", 1, "a", "absent", afterClose=True)]}
code, body, rec = close(busy, waiting)
eq("3: open items refuse the close, oldest first, and an afterClose entry blocks nothing", (code, body, rec),
   (409, {"error": "items_open", "open": 3,
          "nights": [{"date": "2026-12-03", "n": 1}, {"date": "2026-12-09", "n": 2}]}, None))

# ---- 4. the totals are the effective marks ----
done = {
    "2026-12-03": [entry("2026-12-03", 1, "x-b1", "off", item="over:x-b1", answer=0)],
    "2026-12-09": [entry("2026-12-09", 1, "x-b1", "duty", busId="b1", seat="extra", item="over:x-b1", answer=1),
                   entry("2026-12-09", 2, "x-b2", "off", item="over:x-b2", answer=0)],
    # changed after the night ended, with a reason: the stored night still says duty
    "2026-12-12": [entry("2026-12-12", 1, "a", "leave", reason="went home")],
    "2026-12-05": waiting["2026-12-05"],
}
code, body, rec = close(busy, done)
eq("4: all settled closes", (code, body.get("ok"), body.get("already")), (200, True, False))
eq("4: the answer carries the record", body.get("record"), rec)
want = {}
for d, stored in busy.items():
    for c, p in R.settle(stored, done.get(d, []), None, LATER)["people"].items():
        want.setdefault(c, dict.fromkeys(R.MARKS, 0))[p["mark"]] += 1
eq("4: totals are settle's effective marks", rec["people"], want)
eq("4: a change after the night is counted", rec["people"]["a"], {"duty": 30, "off": 0, "leave": 1, "absent": 0})
eq("4: an answered item is counted", rec["people"]["x-b1"], {"duty": 1, "off": 1, "leave": 0, "absent": 0})
eq("4: the hm- record of contract 3.3", {k: v for k, v in rec.items() if k != "people"},
   {"id": "hm-2026-12", "month": "2026-12", "rules": 1, "at": R.night_start("2026-12-31"), "closedAt": LATER,
    "closedBy": "u-owner", "closedByName": "Test Owner", "nights": ["2026-12-01", "2026-12-31"]})
# whatever has happened since, a closed month answers with what was stored
code, body, again = close({}, now=LATER + 1, existing=rec)
eq("4: closed before gives already with that record", (code, body, again),
   (200, {"ok": True, "already": True, "record": rec}, rec))

# ---- 5. bad_month ----
for ym in ("2026-13", "2026-1", "", "2026-00", "2026-12-01", None):
    check("5: %r is no month" % (ym,), not M.is_month(ym))
    eq("5: %r is bad_month" % (ym,), close(full, ym=ym), (400, {"error": "bad_month"}, None))

if fails:
    print("\n%d FAILED: %s" % (len(fails), ", ".join(fails)))
    sys.exit(1)
print("\nall passed")
