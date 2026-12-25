#!/usr/bin/env python3
"""Which buses are in service, and the WhatsApp reminders about their policies.

insurance-tracker-owner-answers.md §1 (GET /insurance/active) and §5 (POST
/ai/insurance). The rules are insurance_jobs.py's, called directly on plain
dicts; the routes run on a real server over a throwaway SQLite file, with a fake
in WhatsApp's place, so nothing is ever sent. What this file holds, each because
getting it wrong is silent:

  * A running bus is never dropped from the tracker: GPS, fuel or redBus alone is
    enough, however its registration is written, and with no bus record at all.
  * A reminder goes once per (bus, expiry, threshold) to each recipient, is
    recorded only after WhatsApp accepted it, and the record is on no device.
  * A recipient's number is in no answer and no log line.

R2 (stage-5 F3) checks shown red by break-and-run: with the given-up branch of insurance_tick put back to
`out["failed"] += 1` the "failed (502) only in the runs where a real send failed" check fails (runs 4-6 answer 502);
with the final status changed to `502 if out["failed"] or out.get("gaveUp")` the same check fails (runs 4-6 are 502);
with gaveUp never counted, both that check and the "new failure" check fail.

Every number, registration and token below is made up.

    python3 test_insurance_jobs.py
"""
import ast
import calendar
import contextlib
import io
import json
import os
import re
import secrets
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request

os.environ["DB_PATH"] = tempfile.mktemp(suffix=".db")
os.environ["AI_CRON_TOKEN"] = "c" * 40
for k in ("DATABASE_URL", "TURSO_URL", "TURSO_DATABASE_URL", "ENABLE_DEMO_SEED", "WA_TOKEN", "WA_PHONE_ID",
          "WA_INSURANCE_TEMPLATE", "INSURANCE_WA_TO", "WA_TEMPLATE_LANG"):
    os.environ.pop(k, None)
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import insurance_jobs as J  # noqa: E402

fails = []
DAY = 86_400_000


def check(name, cond, got=None):
    print(("  ok  " if cond else " FAIL ") + name + ("" if cond or got is None else " -> %r" % (got,)))
    if not cond:
        fails.append(name)


def ist(y, mo, d, h=0, mi=0, s=0):
    """An IST wall-clock moment as epoch ms."""
    return (calendar.timegm((y, mo, d, h, mi, s)) - 19_800) * 1000


NOW = ist(2026, 12, 15, 12)

with open(os.path.join(HERE, "insurance_jobs.py"), encoding="utf-8") as f:
    tree = ast.parse(f.read())
mods = {a.name for n in ast.walk(tree) if isinstance(n, ast.Import) for a in n.names} \
    | {n.module for n in ast.walk(tree) if isinstance(n, ast.ImportFrom)}
check("insurance_jobs imports the standard library and claim_mail only",
      all(m in sys.stdlib_module_names or m == "claim_mail" for m in mods), mods)

# ------------------------------------------------------------------ 1. registrations
print("\n1. canon_reg: one form for one bus, read from the start of the name")
for text, want in (("NL07B687", "NL07B0687"), ("NL07B0687", "NL07B0687"), ("mp 44 zd 471", "MP44ZD0471"),
                   ("RJ14-PF-0306", "RJ14PF0306"), (" rj 9 gb 12 ", "RJ09GB0012"), ("MP44 ZD.471", "MP44ZD0471"),
                   # A suffix is not part of the plate: this bus is running, and its only record is written so.
                   ("NL07B0684 - hault", "NL07B0684"), ("RJ14TG4677 - hault", "RJ14TG4677"),
                   ("NL07B0684hault", "NL07B0684"), ("NL07B0684 (2)", "NL07B0684"),
                   # It has to START with a registration.
                   ("1217", None), ("9979", None), ("5920", None), ("", None), ("  ", None), (None, None), (1217, None),
                   ("bus NL07B0684", None), ("AIRFI-000306", None), ("NL07B", None), ("RJ14123", None),
                   ("RJ14PF03061", None), ("NL०७B0684", None)):
    check("%r -> %r" % (text, want), J.canon_reg(text) == want, J.canon_reg(text))

# ------------------------------------------------------------------ 2. in service
print("\n2. active_buses: any one source is enough")


def bus(bid, reg, **kw):
    return dict({"id": bid, "regNo": reg}, **kw)


def fill(bid, at, **kw):
    return dict({"id": "f-%s-%s" % (bid, at), "busId": bid, "at": at}, **kw)


def assign(date, *regs, **kw):
    return dict({"id": "as-1-" + date, "serviceId": "1", "date": date, "obs": [{"vehicleNo": r} for r in regs]}, **kw)


def act(buses=(), fuel=(), rb=(), gps=(), now=NOW, **kw):
    return J.active_buses(list(buses), list(fuel), list(rb), list(gps), now, **kw)


B1 = bus("b1", "NL07B687")
H = 3_600_000
got = act([B1], fuel=[fill("b1", NOW - 2 * DAY), fill("b1", NOW - 5 * DAY)])
check("fuel alone, its latest fill last seen",
      got == [{"busId": "b1", "reg": "NL07B0687", "sources": ["fuel"], "lastSeen": NOW - 2 * DAY}], got)
got = act([B1], gps=[{"reg": "NL07B0687", "lastPing": NOW - H}])
check("GPS alone, matched across the two spellings",
      got == [{"busId": "b1", "reg": "NL07B0687", "sources": ["gps"], "lastSeen": NOW - H}], got)
got = act([B1], rb=[assign("2026-12-10", "NL07B0687")])
check("redBus alone, seen on the day it was assigned",
      [(r["busId"], r["sources"]) for r in got] == [("b1", ["redbus"])]
      and ist(2026, 12, 10) <= got[0]["lastSeen"] < ist(2026, 12, 11), got)
at = ist(2026, 12, 10, 18)
got = act([B1], rb=[dict(assign("2026-12-10"), obs=[{"vehicleNo": "XX01AA0001", "at": at - H}, {"vehicleNo": "NL07B0687", "at": at}])])
check("...at the moment redBus showed it when that is kept, and every vehicle of the day counts",
      [(r["busId"], r["reg"], r["lastSeen"]) for r in got] == [("b1", "NL07B0687", at), (None, "XX01AA0001", at - H)], got)
got = act([B1], [fill("b1", NOW - 3 * DAY)], [assign("2026-12-14", "NL07B687")], [{"reg": "nl 07 b 687", "lastPing": NOW - H}])
check("all three: one row, its sources in order, the latest of them",
      got == [{"busId": "b1", "reg": "NL07B0687", "sources": ["gps", "fuel", "redbus"], "lastSeen": NOW - H}], got)
check("a bus no source has seen is not in service", act([B1]) == [])

print("\n   the 30-day edge")
for what, kw_in, kw_out in (
        ("a fill", {"fuel": [fill("b1", NOW - 30 * DAY)]}, {"fuel": [fill("b1", NOW - 30 * DAY - 1)]}),
        ("a ping", {"gps": [{"reg": "NL07B0687", "lastPing": NOW - 30 * DAY}]},
         {"gps": [{"reg": "NL07B0687", "lastPing": NOW - 30 * DAY - 1}]}),
        ("an assignment", {"rb": [assign("2026-11-15", "NL07B0687")]}, {"rb": [assign("2026-11-14", "NL07B0687")]})):
    check("%s 30 days ago counts" % what, len(act([B1], **kw_in)) == 1)
    check("  ...one older does not", act([B1], **kw_out) == [])
check("`days` moves it", act([B1], fuel=[fill("b1", NOW - 10 * DAY)], days=7) == [])
check("a phone a few minutes fast still counts", len(act([B1], fuel=[fill("b1", NOW + 4 * 60_000)])) == 1)
check("a fill dated next year does not keep a bus in service", act([B1], fuel=[fill("b1", NOW + 365 * DAY)]) == [])

print("\n   what is ignored, and what is running with no record")
check("a deleted bus's fuel", act([bus("b1", "NL07B687", _deleted=True)], fuel=[fill("b1", NOW)]) == [])
check("a deleted fill", act([B1], fuel=[fill("b1", NOW, _deleted=True)]) == [])
check("a deleted assignment", act([B1], rb=[assign("2026-12-14", "NL07B0687", _deleted=True)]) == [])
got = act([bus("b1", "NL07B687", _deleted=True)], gps=[{"reg": "NL07B0687", "lastPing": NOW}])
check("a deleted bus still running: busId null", [(r["busId"], r["reg"]) for r in got] == [(None, "NL07B0687")], got)
got = act([B1], rb=[assign("2026-12-14", "RJ14PF0207")])
check("a registration with no bus record: busId null", [(r["busId"], r["reg"]) for r in got] == [(None, "RJ14PF0207")], got)
check("names that are no registration are no bus",
      act([bus("b9", "1217")], [fill("b9", NOW)], [assign("2026-12-14", "", "1217")], [{"reg": "9979", "lastPing": NOW}]) == [])
junk = act([B1, None, {"id": 5, "regNo": "NL07B0001"}, {"id": "x"}], [None, fill("b1", "soon"), fill("b1", True), {"at": NOW, "busId": {}}],
           [None, {"date": "soon", "obs": [{}]}, {"date": "2026-12-14", "obs": [None, {}]}], [None, {}, {"reg": "NL07B0687", "lastPing": None}])
check("records with fields missing or of the wrong kind are passed over", junk == [], junk)

print("\n   a name with a suffix, and two records for one bus")
HAULT = bus("b-h", "NL07B0684 - hault")
got = act([HAULT], [fill("b-h", NOW - DAY)], gps=[{"reg": "NL07B0684 - hault", "lastPing": NOW - H}])
check("the bus whose only record is '... - hault' is in service, with its record",
      got == [{"busId": "b-h", "reg": "NL07B0684", "sources": ["gps", "fuel"], "lastSeen": NOW - H}], got)
P_OK, P_SHORT = bus("b-z", "RJ14PF0207"), bus("b-a", "RJ14PF207")
PING = [{"reg": "RJ14PF0207", "lastPing": NOW - H}]
for order in ([P_OK, P_SHORT], [P_SHORT, P_OK]):
    first = order[0]["id"]
    got = act(order, [fill("b-a", NOW - DAY)], gps=PING)
    check("the one with fuel in the window, whichever comes first (%s)" % first, [r["busId"] for r in got] == ["b-a"], got)
    got = act(order, [fill("b-a", NOW - 31 * DAY)], gps=PING)
    check("...old fuel does not count: the one written as the plate is (%s)" % first, [r["busId"] for r in got] == ["b-z"], got)
    got = act(order, [fill("b-a", NOW - DAY), fill("b-z", NOW - 2 * DAY)])
    check("...both fuelled: the one written as the plate is, one row with the latest fill (%s)" % first,
          [(r["busId"], r["lastSeen"]) for r in got] == [("b-z", NOW - DAY)], got)
T1, T2 = bus("b-2", "RJ14TG4677 - hault"), bus("b-1", "RJ14 TG 4677")
for order in ([T1, T2], [T2, T1]):
    got = act(order, gps=[{"reg": "RJ14TG4677", "lastPing": NOW}])
    check("...neither fuelled nor written so: the lowest id (%s first)" % order[0]["id"], [r["busId"] for r in got] == ["b-1"], got)

# One record marked as the duplicate of the other (kind 'off', reason 'duplicate'): it is not the bus, though people fuel it.
MARK = {"id": "off-b-a", "kind": "off", "busId": "b-a", "on": True, "reason": "duplicate"}
for order in ([P_OK, P_SHORT], [P_SHORT, P_OK]):
    got = act(order, [fill("b-a", NOW - DAY)], gps=PING, off=J.marked_off([MARK]))
    check("...one marked as a duplicate and fuelled: the other (%s first)" % order[0]["id"], [r["busId"] for r in got] == ["b-z"], got)
    got = act(order, [fill("b-a", NOW - DAY)], gps=PING, off=J.marked_off([dict(MARK, on=False)]))
    check("...the mark taken off again: the one with fuel (%s first)" % order[0]["id"], [r["busId"] for r in got] == ["b-a"], got)
got = act([P_SHORT], [fill("b-a", NOW - DAY)], off=J.marked_off([MARK]))
check("...marked, and the only record there is: still that one, so that the page can say why", [r["busId"] for r in got] == ["b-a"], got)
check("a mark of the wrong kind, off, or without a bus marks nothing",
      J.marked_off([dict(MARK, kind="hand"), dict(MARK, on=False), dict(MARK, on="yes"), dict(MARK, busId=None), dict(MARK, busId=["b-a"])]) == set())

# ------------------------------------------------------------------ 3. which reminders are due
print("\n3. due_reminders: 45 days, then 15")


def day_ahead(n):
    """The day n days after NOW's, as an expiry the app stores: local midnight in ms."""
    return ist(2026, 12, 15) + n * DAY


def insured(bid, n, reg="NL07B0687", **kw):
    return bus(bid, reg, docs=[dict({"type": "Insurance", "number": "T/1", "expiry": day_ahead(n)}, **kw)])


def due(buses, sent=(), now=NOW, active=None):
    rows = active if active is not None else [{"busId": b["id"], "reg": J.canon_reg(b["regNo"])} for b in buses]
    return J.due_reminders(rows, buses, set(sent), now)


check("46 days: not yet", due([insured("b1", 46)]) == [])
got = due([insured("b1", 45)])
check("45 days: due", got == [{"busId": "b1", "reg": "NL07B0687", "expiry": "2027-01-29", "days": 45, "threshold": 45,
                              "key": "b1|2027-01-29|45"}], got)
k45 = J.reminder_key("b1", "2027-01-29", 45)
later = day_ahead(30) + 12 * H
check("...once sent, not again at 44, 30 or 16 days",
      all(due([insured("b1", 45)], {k45}, NOW + n * DAY) == [] for n in (0, 1, 15, 29)))
got = due([insured("b1", 45)], {k45}, later)
check("...and again at 15 days", [(d["days"], d["threshold"]) for d in got] == [(15, 15)], got)
k15 = got[0]["key"] if got else None
check("...once", all(due([insured("b1", 45)], {k45, k15}, later + n * DAY) == [] for n in range(16)))
check("a bus first seen 10 days before gets the 15-day reminder alone",
      [d["threshold"] for d in due([insured("b1", 10)])] == [15])
check("the last day itself is still due", [d["days"] for d in due([insured("b1", 0)])] == [0])
check("...until midnight", [d["days"] for d in due([insured("b1", 0)], now=ist(2026, 12, 15, 23, 59))] == [0])
check("one already expired is not reminded", due([insured("b1", -1)]) == [])
renewed = bus("b1", "NL07B0687", docs=[{"type": "Insurance", "number": "T/1", "expiry": day_ahead(5)},
                                      {"type": "insurance ", "number": "T/2", "expiry": day_ahead(40)}])
got = due([renewed], {k45, k15, J.reminder_key("b1", "2026-12-20", 15)})
check("a renewal is the paper that runs out last, and its new expiry starts afresh",
      [(d["expiry"], d["threshold"]) for d in got] == [("2027-01-24", 45)], got)
check("a renewal further off than 45 days ends the reminding",
      due([bus("b1", "NL07B0687", docs=renewed["docs"][:1] + [{"type": "Insurance", "expiry": day_ahead(370)}])]) == [])
check("a removed paper is no policy", due([insured("b1", 10, removedAt=1)]) == [])
check("an expiry kept as text is the same day", [d["expiry"] for d in due([insured("b1", 0, expiry="2026-12-25")])] == ["2026-12-25"])
check("no paper, no expiry, another paper: nothing", due([bus("b1", "NL07B0687"), insured("b2", 1, expiry=None),
                                                         insured("b3", 5, type="PUC")]) == [])
check("a bus not in service is not reminded", due([insured("b1", 10)], active=[]) == [])
check("a running bus with no record is passed over", due([], active=[{"busId": None, "reg": "NL07B0687"}]) == [])
got = due([insured("b1", 40, "NL07B0687"), insured("b2", 3, "RJ14PF0207"), insured("b3", 3, "MP44ZD0471")])
check("the soonest first, then by registration", [d["busId"] for d in got] == ["b3", "b2", "b1"], got)

print("\n   the sending hours, the message and the recipients")
for h, mi, s, want in ((8, 59, 59, False), (9, 0, 0, True), (14, 0, 0, True), (19, 59, 59, True), (20, 0, 0, False),
                       (2, 0, 0, False)):
    check("%02d:%02d:%02d IST %s" % (h, mi, s, "sends" if want else "does not"),
          J.in_send_window(ist(2026, 12, 15, h, mi, s)) is want)
batch, params = J.one_message(got)
check("the parameters are the count and the list", params == [
    "3", "MP44ZD0471 on 18 Dec 2026 (3 days left); RJ14PF0207 on 18 Dec 2026 (3 days left); "
         "NL07B0687 on 24 Jan 2027 (40 days left)"], params)
check("1 day and today are said as such", J.one_message(due([insured("b1", 1), insured("b2", 0, "RJ14PF0207")]))[1][1]
      == "RJ14PF0207 on 15 Dec 2026 (today); NL07B0687 on 16 Dec 2026 (1 day left)")
many = due([insured("b%03d" % n, 20, "RJ14PF%04d" % n) for n in range(60)])
batch, params = J.one_message(many)
check("a long list is cut to what one message takes, and the count is of what is in it",
      0 < len(batch) < 60 and params[0] == str(len(batch)) and len(params[1]) <= J.LIST_MAX
      and params[1].count("RJ14PF") == len(batch), params)
check("...with no line break or tab, which Meta refuses", not re.search(r"[\n\t]|\s{4}", params[1]))
A, B = "91" + "1".zfill(10), "91" + "2".zfill(10)        # nobody's
check("recipients: digits, the country code added to ten, repeats and blanks dropped",
      J.recipients(" +91 %s-%s, %s ,,%s" % (A[2:7], A[7:], B[2:], A)) == ([A, B], 0), J.recipients("x"))
check("...an entry that is no number is counted", J.recipients("owner, 12345," + A) == ([A], 2))
check("...nothing set", J.recipients("") == ([], 0) and J.recipients(None) == ([], 0))

# ------------------------------------------------------------------ 4. the server
print("\n4. The job: POST /ai/insurance")
import sync_server as S  # noqa: E402

LOG = io.StringIO()
sends = []
tried = []                   # every number the fake was asked for, refused or not
refuse = set()               # the numbers the fake refuses


def fake_send(token, phone_id, to, name, language="en", body_params=None):
    tried.append(to)
    if to in refuse:
        raise S.wa_client.WAError("HTTP 400: cannot reach " + to)
    sends.append({"to": to, "name": name, "lang": language, "params": body_params})
    return {"messages": [{"id": "x"}]}


def put(store, rid, data):
    with S._lock:
        c = S.db()
        rev = c.execute("SELECT COALESCE(MAX(rev),0) FROM records").fetchone()[0]
        S._upsert_record(c, store, rid, dict(data, id=rid), S.now_ms(), rev)
        c.commit()
        c.close()


def log_keys():
    c = S.db()
    rows = c.execute("SELECT k,v FROM sys WHERE k LIKE 'insremind:%'").fetchall()
    c.close()
    return {k[len("insremind:"):]: json.loads(v) for k, v in rows}


def sys_rows():
    c = S.db()
    rows = c.execute("SELECT k,v FROM sys WHERE k LIKE 'insremind%'").fetchall()
    c.close()
    return [list(r) for r in rows]


def locked():
    c = S.db()
    n = c.execute("SELECT COUNT(*) FROM sys WHERE k='insremindlock'").fetchone()[0]
    c.close()
    return n


def forget_failures():
    """The sections below share one simulated day, and a recipient is only failed so often on one."""
    c = S.db()
    c.execute("DELETE FROM sys WHERE k LIKE 'insremindfail:%'")
    c.commit()
    c.close()


def tick(now):
    sends.clear()
    tried.clear()
    with contextlib.redirect_stdout(LOG):
        st, body = S.insurance_tick(now=now, send=fake_send)
    return st, body, [(s["to"], s["params"]) for s in sends]


put("buses", "b1", insured("b1", 45))
put("buses", "b-idle", insured("b-idle", 10, "RJ14PF0207"))            # no source has seen it
put("buses", "b-off", insured("b-off", 10, "MP44ZD0471"))
put("policies", "off-b-off", {"kind": "off", "busId": "b-off", "on": True, "reason": "sold"})
for n in range(60):                                                  # in service on every day this file asks about
    put("fuel", "f-%d" % n, fill("b1", NOW + n * DAY - H))
    put("fuel", "g-%d" % n, fill("b-off", NOW + n * DAY - H))

st, body, out = tick(NOW)
check("nothing set up: 200, configured false, nothing sent", (st, body, out) == (200, {"ok": True, "configured": False}, []), body)
check("/health says so", S.insurance_wa_set() is False)
S.WA_TOKEN, S.WA_PHONE_ID, S.WA_INSURANCE_TEMPLATE, S.INSURANCE_WA_TO = "t", "p", "tmpl", "+%s, %s" % (A, B)
for name in ("WA_TOKEN", "WA_PHONE_ID", "WA_INSURANCE_TEMPLATE", "INSURANCE_WA_TO"):
    was = getattr(S, name)
    setattr(S, name, "")
    check("...and with only %s missing" % name, tick(NOW)[:2] == (200, {"ok": True, "configured": False})
          and not sends and S.insurance_wa_set() is False)
    setattr(S, name, was)
check("all four set: insuranceWaSet", S.insurance_wa_set() is True)

for hour in (8, 20):
    st, body, out = tick(ist(2026, 12, 15, hour))
    check("%02d:00 IST: nothing sent and nothing recorded" % hour, st == 200 and out == [] and log_keys() == {}, body)

refuse.update((A, B))
st, body, out = tick(NOW)
check("a send WhatsApp refuses is not recorded", out == [] and log_keys() == {}, log_keys())
check("...and the answer is not 200, so the scheduler's run says so", st == 502 and body.get("failed") == 2
      and body.get("ok") is False, body)
check("...and the run's lock is given back", locked() == 0)
refuse.clear()

TEXT = ["1", "NL07B0687 on 29 Jan 2027 (45 days left)"]
st, body, out = tick(NOW)
check("the next run sends it: one message to each, the bus in service and no other", st == 200
      and out == [(A, TEXT), (B, TEXT)], out)
check("...through the approved template, in its language", {(s["name"], s["lang"]) for s in sends} == {("tmpl", "en")})
check("...recorded once, for both", [(k, len(v)) for k, v in log_keys().items()] == [("b1|2027-01-29|45", 2)], log_keys())
st, body, out = tick(NOW + 10 * 60_000)
check("ten minutes later: nothing", st == 200 and out == [] and body.get("sent") == 0, out)
check("nor any day until 15 are left", all(tick(NOW + n * DAY)[2] == [] for n in range(1, 30)))
st, body, out = tick(NOW + 30 * DAY)
check("15 days before: once more to each", [p for _, p in out] == [["1", "NL07B0687 on 29 Jan 2027 (15 days left)"]] * 2, out)
check("...and never again for this policy", all(tick(NOW + n * DAY)[2] == [] for n in range(30, 50)))
put("buses", "b1", insured("b1", 85))
st, body, out = tick(NOW + 41 * DAY)
check("a renewal, its new expiry 44 days off, starts afresh", [p for _, p in out]
      == [["1", "NL07B0687 on 10 Mar 2027 (44 days left)"]] * 2, out)

print("\n   one recipient failing")
forget_failures()
put("buses", "b1", insured("b1", 15))
refuse.add(A)
st, body, out = tick(NOW)
check("the other is still sent theirs", st == 502 and [t for t, _ in out] == [B] and body.get("sent") == 1, (st, body, out))
st, body, out = tick(NOW + 60_000)
check("...and not sent it again while the first keeps failing", out == [] and body.get("failed") == 1, (body, out))
refuse.clear()
st, body, out = tick(NOW + 120_000)
check("...and the first gets theirs when it works", st == 200 and [t for t, _ in out] == [A], out)

print("\n   one that keeps failing: three tries a day")
forget_failures()
put("buses", "b1", insured("b1", 12))
refuse.add(A)
runs = [(tick(NOW + n * 600_000), list(tried)) for n in range(6)]
check("tried in the first three runs of the day and not again", [t.count(A) for _, t in runs] == [1, 1, 1, 0, 0, 0], runs)
# R2 (v2 stage-5 F3): this check used to say [(502, 1)] * 6, i.e. a number that had used up its three tries was still
# "failed" in every later run, so ai-jobs.yml went red ~66 times a day. Changed on purpose: only a real failed send is
# "failed" (runs 1-3, the third being the exhaustion that surfaces once); later runs are 200 and say gaveUp.
check("...failed (502) only in the runs where a real send failed, then 200 with the number given up",
      [(r[0], r[1].get("failed", 0), r[1].get("gaveUp", 0), r[1].get("ok")) for r, _ in runs]
      == [(502, 1, 0, False)] * 3 + [(200, 0, 1, True)] * 3, runs)
check("...the other got theirs once, in the first", [t.count(B) for _, t in runs] == [1, 0, 0, 0, 0, 0], runs)
check("...and the log says why nothing was tried", "recipient 1 of 2 not tried: 3 sends failed today" in LOG.getvalue())
D = "91" + "4".zfill(10)                      # a NEW failure while A is given up still turns the run red
S.INSURANCE_WA_TO = "%s, %s" % (A, D)
refuse.add(D)
st, body, out = tick(NOW + 6 * 600_000)
check("a new failure in a run where another number is given up: 502, failed 1, gaveUp 1", (st, body.get("failed"), body.get("gaveUp")) == (502, 1, 1), (st, body))
S.INSURANCE_WA_TO = "%s, %s" % (A, B)
refuse.discard(D)
c = S.db()
c.execute("DELETE FROM sys WHERE k=?", (S._INS_FAILS + S.hashlib.sha256(D.encode()).hexdigest()[:16],))
c.commit()
c.close()
refuse.clear()
check("working again the same day, it waits for the next", tick(ist(2026, 12, 15, 19))[2] == [] and not tried)
st, body, out = tick(ist(2026, 12, 16, 9))
check("the next day, by India's calendar, it is tried again", st == 200 and [t for t, _ in out] == [A], (st, body, out))
refuse.add(A)
put("buses", "b1", insured("b1", 11))
check("...with that day's own three", [tick(ist(2026, 12, 16, 10, n))[0] and len(tried) for n in range(5)] == [2, 1, 1, 0, 0])
S.INSURANCE_WA_TO = "%s, %s" % (B, "91" + "3".zfill(10))
put("buses", "b1", insured("b1", 10))
check("a number put right in INSURANCE_WA_TO is a new recipient, not held to the old one's failures",
      [t for t, _ in tick(ist(2026, 12, 16, 11))[2]] == [B, "91" + "3".zfill(10)])
c = S.db()
check("one row a recipient, whatever the day", c.execute("SELECT COUNT(*) FROM sys WHERE k LIKE 'insremindfail:%'").fetchone()[0] == 1)
c.close()
refuse.clear()
forget_failures()

print("\n   a long list, and two runs at once")
for n in range(40):
    put("buses", "m%02d" % n, insured("m%02d" % n, 30, "RJ14PA%04d" % n))
    put("fuel", "m%02d" % n, fill("m%02d" % n, NOW))
S.INSURANCE_WA_TO = A
told, runs = [], 0
while runs < 10:
    st, body, out = tick(NOW + runs * 600_000)
    if not out:
        break
    runs += 1
    check("run %d sends one message" % runs, len(out) == 1)
    told += re.findall(r"RJ14PA\d{4}", out[0][1][1])
check("...until every bus was listed, each once", sorted(told) == ["RJ14PA%04d" % n for n in range(40)] and runs > 1, (runs, told))
put("buses", "b1", insured("b1", 14))
with contextlib.redirect_stdout(LOG):
    S._insurance_lock("%d other" % NOW, NOW)
st, body, out = tick(NOW)
check("a run already sending: this one sends nothing", st == 200 and out == [], body)
st, body, out = tick(NOW + 10 * 60_000)
check("...but one that died does not hold it for ever", len(out) == 1 and locked() == 0, out)

print("\n   nothing of it leaves the server")
S.INSURANCE_WA_TO = "%s, owner" % A
answer = S.insurance_tick(now=NOW, send=fake_send)[1]
check("an entry that is not a number is said, as a count", answer.get("badNumbers") == 1, answer)
refuse.add(A)
put("buses", "b1", insured("b1", 13))
answer = json.dumps(tick(NOW)[1])
logged = LOG.getvalue()
check("a refused send is logged, by its place in the list", "recipient 1 of 1 not sent" in logged, logged[-300:])
check("no recipient's number is in any log line, answer or stored record",
      not any(n in text for n in (A, B, A[2:], B[2:]) for text in (logged, answer, json.dumps(sys_rows()))))
check("no registration is in the answer, which the scheduler prints", not re.search(r"[A-Z]{2}\d{2}[A-Z]", answer), answer)
refuse.clear()


def pulled(role):
    seen, since = [], 0
    while True:
        page = S.pull(since, actor={"id": "u-x", "role": role})
        seen += page["records"]
        if not page["more"]:
            return json.dumps(seen)
        since = page["maxRev"]


check("no device receives the sent log, the owner's included", log_keys()
      and not any("insremind" in t or "|45" in t for t in (pulled("owner"), pulled("office"))))

# ------------------------------------------------------------------ 5. the routes
print("\n5. The routes, on a real server")


def ask(path, token=None, method="GET"):
    req = urllib.request.Request(BASE + path, method=method, data=b"{}" if method == "POST" else None)
    if token:
        req.add_header("Authorization", "Bearer " + token)
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status, json.loads(r.read() or b"{}"), r.headers
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"{}"), e.headers


from http.server import ThreadingHTTPServer  # noqa: E402

with contextlib.redirect_stdout(LOG):
    S.bootstrap()
    srv = ThreadingHTTPServer(("127.0.0.1", 0), S.Handler)
    BASE = "http://127.0.0.1:%d" % srv.server_address[1]
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    tokens = {}
    for role in sorted(S.v2_perms.ALL_ROLES):
        while True:
            pin = "%04d" % secrets.randbelow(10000)
            if len(set(pin)) > 1 and not S.pin_refusal("u-none", role, pin):
                break
        tokens[role] = S.do_login(S.create_user("Test " + role, role, pin)["id"], pin)["token"]
    t0 = S.now_ms()
    put("buses", "live-1", bus("live-1", "UP80CT123"))
    put("fuel", "live-f", fill("live-1", t0 - DAY))
    put("rbassign", "as-9", dict(assign(S._ist_day(t0), "DL01ZZ0009"), serviceId="9"))
    S.LIVE_GPS.clear()                   # the feed is read from the stored positions, as a fresh container has to
    S.ingest_gps([{"vehicleReg": "UP80 CT 0123", "deviceId": "dev-1", "lat": 1, "lng": 1, "speedKph": 0,
                   "timestamp": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(t0 / 1000))}])
    S.LIVE_GPS.clear()

check("GET /insurance/active with no session: 401", ask("/insurance/active")[0] == 401)
check("...with the scheduler's token: 401", ask("/insurance/active", "c" * 40)[0] == 401)
for role, tok in sorted(tokens.items()):
    st, body, head = ask("/insurance/active", tok)
    if role not in ("owner", "supervisor", "office"):
        check("a %-11s: 403, and nothing in it" % role, st == 403 and "buses" not in body, (st, body))
        continue
    rows = {b["reg"]: b for b in body.get("buses") or []}
    check("the %-10s: 200, {asOf, days, buses} and no more" % role, st == 200 and sorted(body) == ["asOf", "buses", "days"]
          and body["days"] == 30 and abs(body["asOf"] - t0) < 60_000, body)
    check("  ...a bus by fuel and by the stored GPS feed, with its record",
          rows.get("UP80CT0123", {}).get("busId") == "live-1" and rows["UP80CT0123"]["sources"] == ["gps", "fuel"], rows.get("UP80CT0123"))
    check("  ...one redBus alone shows, with none", rows.get("DL01ZZ0009", {}).get("busId", 0) is None
          and rows["DL01ZZ0009"]["sources"] == ["redbus"], rows.get("DL01ZZ0009"))
    check("  ...never kept by a cache", head.get("Cache-Control") == "no-store")
st, body, _ = ask("/v2/data/insurance/active", tokens["office"])
check("the new app's own address for it answers too", st == 200 and "buses" in body, st)

S.WA_INSURANCE_TEMPLATE = ""                                       # whatever the hour, nothing is sent from here on
check("POST /ai/insurance with no session: 401", ask("/ai/insurance", method="POST")[0] == 401)
check("...a wrong token: 401", ask("/ai/insurance", "x" * 40, "POST")[0] == 401)
check("...a driver: 403", ask("/ai/insurance", tokens["driver"], "POST")[0] == 403)
check("...the scheduler: 200, configured false", ask("/ai/insurance", "c" * 40, "POST")[:2] == (200, {"ok": True, "configured": False}))
health = ask("/health")[1]
check("/health: insuranceWaSet false without the template", health.get("insuranceWaSet") is False)
S.WA_INSURANCE_TEMPLATE = "tmpl"
health = ask("/health")[1]
check("...true with it, and permsOk with the new roles", health.get("insuranceWaSet") is True and health.get("permsOk") is True)
check("...and no number in it", A not in json.dumps(health))
srv.shutdown()

with open(os.path.join(HERE, ".github", "workflows", "ai-jobs.yml"), encoding="utf-8") as f:
    wf = f.read()
jobs = re.search(r"for job in ([a-z ]+); do", wf)
check("the scheduler starts it", jobs and "insurance" in jobs.group(1).split(), jobs and jobs.group(1))

print("\nRESULT: " + ("ALL PASS" if not fails else "%d FAILED -> %s" % (len(fails), fails)))
sys.exit(1 if fails else 0)
