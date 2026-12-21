#!/usr/bin/env python3
"""bustime_store: the bus-timing tables, and the positions /gps/ingest now keeps for them.

The tables are server-only: nothing in them is a `records` row, so nothing reaches a phone
through /pull (the gpsevents lesson, test_gpshistory.py). A failure to keep a position must
never fail /gps/ingest, which AirFi retries.

    python3 test_bustime_store.py
"""
import os, sys, tempfile

os.environ["DB_PATH"] = tempfile.mktemp(suffix=".db")
os.environ.pop("ENABLE_DEMO_SEED", None)
for k in ("DATABASE_URL", "TURSO_URL", "TURSO_DATABASE_URL"):
    os.environ.pop(k, None)
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import sync_server as S  # noqa: E402
import bustime_store as B  # noqa: E402

fails = []


def check(name, cond):
    print(("  ok  " if cond else " FAIL ") + name)
    if not cond:
        fails.append(name)


c = S.db()

print("Timetable")
rows = [
    {"service_id": "125484", "route": "Jaipur → Varanasi", "seq": 0, "stop": "Jaipur Polovictory",
     "lat": 26.9230123, "lng": 75.7990456, "time": "18:00", "day": 0, "kind": "boarding", "point_id": "11"},
    {"service_id": "125484", "route": "Jaipur → Varanasi", "seq": 1, "stop": "Agra",
     "lat": 27.1767, "lng": 78.0081, "time": "23:30", "day": 0, "kind": "both", "point_id": None},
    {"service_id": "125484", "route": "Jaipur → Varanasi", "seq": 2, "stop": "Varanasi",
     "lat": 25.3176, "lng": 82.9739, "time": "11:01", "day": 1, "kind": "dropping", "point_id": None},
]
check("import returns the number of services", B.import_schedule(c, rows) == 1)
st = B.service_stops(c, "125484", "2026-12-11")
check("three stops come back in order", [s.seq for s in st] == [0, 1, 2])
check("the next-day stop is dated the day after departure",
      st[2].sched_ms == B.ist_ms("2026-12-12", "11:01"))
check("a dropping point is not a boarding stop", st[2].boarding is False and st[1].boarding is True)
check("coordinates keep their precision (not float4)", abs(st[0].lat - 26.9230123) < 1e-7)
check("the service is listed", [s["service_id"] for s in B.services(c)] == ["125484"])
B.import_schedule(c, rows[:2])
check("importing again replaces that service's stops", len(B.service_stops(c, "125484", "2026-12-11")) == 2)

print("Assignments")
B.set_assignment(c, "2026-12-11", "125484", "RJ14PA1023", "gate")
B.set_assignment(c, "2026-12-11", "125484", "RJ14PA1024", "office")
a = B.assignments(c, "2026-12-11")
check("the later assignment replaces the earlier", a["125484"] == ("RJ14PA1024", "office"))
B.clear_assignment(c, "2026-12-11", "125484")
check("cleared", B.assignments(c, "2026-12-11") == {})

tt = B.timetable(c)
check("the timetable in one read is what each service's own read gives",
      set(tt) == {s["service_id"] for s in B.services(c)} and all(tt[k] == B.stop_rows(c, k) for k in tt))

print("Positions")
T = 1_800_000_000_000
B.add_pings(c, "RJ14PA1023", [(T + 60000, 26.1, 75.1, 40.0), (T, 26.0, 75.0, 0.0)])
B.add_pings(c, "RJ14PA1023", [(T, 26.0, 75.0, 0.0)])
p = B.pings_for(c, "RJ14PA1023", T - 1, T + 120000)
check("a repeated (reg, at) is kept once", len(p) == 2)
check("positions come back in time order", [x.ts for x in p] == [T, T + 60000])
check("a bus near a point is found", B.regs_near(c, 26.0, 75.0, T - 1, T + 1) == ["RJ14PA1023"])
check("and not outside the window", B.regs_near(c, 26.0, 75.0, T + 1, T + 2) == [])
B.prune_pings(c, T + 1)
check("pruning keeps the newer position only", [x.ts for x in B.pings_for(c, "RJ14PA1023", 0, T * 2)] == [T + 60000])

print("Results")
import bustime_engine as E  # noqa: E402
res = E.evaluate_trip(st[:2], [], T)
B.save_trip(c, "2026-12-11", "125484", "RJ14PA1023", res, T)
ev = B.stop_events(c, "2026-12-11", "2026-12-11")
check("one event per stop", [e["seq"] for e in ev] == [0, 1] and ev[0]["reg"] == "RJ14PA1023")
check("trip state kept", B.trip_state(c, "2026-12-11", "125484")["reg"] == "RJ14PA1023")
check("and given with the date's others", B.trip_states(c, "2026-12-11")["125484"] == B.trip_state(c, "2026-12-11", "125484"))
long = [E.Stop(i, "P%d" % i, 26.0 + i * 0.05, 75.0, T + i * 60000) for i in range(160)]
B.save_trip(c, "2026-12-12", "LONG", "RJ14PA1023", E.evaluate_trip(long, [], T), T)
ev = B.stop_events(c, "2026-12-12", "2026-12-12")
check("a trip of 160 stops keeps every one of them", [(e["seq"], e["name"], e["sched_ms"]) for e in ev]
      == [(s.seq, s.name, s.sched_ms) for s in long])
B.save_trip(c, "2026-12-12", "LONG", "RJ14PA2002", E.evaluate_trip(long[:90], [], T + 1), T + 1)
ev = B.stop_events(c, "2026-12-12", "2026-12-12")
check("saved again with 90 stops and another bus, it is those 90 with that bus",
      len(ev) == 90 and {(e["reg"], e["updated"]) for e in ev} == {("RJ14PA2002", T + 1)})
check("report not yet sent", not B.report_sent(c, "2026-12-11"))
B.mark_report_sent(c, "2026-12-11", T)
B.mark_report_sent(c, "2026-12-11", T + 1)
check("report marked sent, twice is fine", B.report_sent(c, "2026-12-11"))

print("Service matches")
B.set_service_map(c, "rb-9001", "125484", confirmed=False)
check("an unconfirmed match is listed", B.service_map(c) == {"rb-9001": ("125484", False)})
B.set_service_map(c, "rb-9001", "125484", confirmed=True)
check("and confirmed", B.service_map(c)["rb-9001"] == ("125484", True))

print("/gps/ingest keeps positions")
evs = [{"vehicleReg": "RJ14 PA 1023", "lat": 26.5, "lng": 75.5, "speedKph": 30, "timestamp": "2026-12-21T10:00:00Z"},
       {"vehicleReg": "RJ14 PA 1023", "lat": 26.6, "lng": 75.6, "speedKph": 31, "timestamp": "2026-12-21T10:01:00Z"},
       {"vehicleReg": "RJ-19-PC-1011", "lat": 26.7, "lng": 75.7, "speedKph": 0, "timestamp": "2026-12-21T10:00:30Z"},
       {"vehicleReg": "RJ14PA1023", "timestamp": "2026-12-21T10:02:00Z"}]
out = S.ingest_gps(evs)
check("ingest accepted all four", out.get("ok") and out.get("accepted") == 4)
lo, hi = S.iso_ms("2026-12-21T09:00:00Z"), S.iso_ms("2026-12-21T11:00:00Z")
reg = S.norm_reg("RJ14 PA 1023")
check("two positions kept under the normal registration", len(B.pings_for(S.db(), reg, lo, hi)) == 2)
check("a third bus kept too", len(B.pings_for(S.db(), S.norm_reg("RJ-19-PC-1011"), lo, hi)) == 1)
check("no bus-timing data is a synced record",
      S.db().execute("SELECT COUNT(*) FROM records WHERE store LIKE 'bt%'").fetchone()[0] == 0)

bad = [{"vehicleReg": "RJ14PA2001", "lat": "north", "lng": 75.0, "timestamp": "2026-12-21T10:00:00Z"},
       {"vehicleReg": "RJ14PA2001", "lat": 26.0, "lng": 75.0, "timestamp": "yesterday-ish"},
       {"vehicleReg": "RJ14PA2001", "lat": 26.1, "lng": 75.1, "timestamp": "2026-12-21T10:05:00Z"}]
S.ingest_gps(bad)
got = B.pings_for(S.db(), "RJ14PA2001", 0, 10 ** 13)
check("a bad latitude or an unreadable time skips that event, not the batch", [p.lat for p in got] == [26.1])

real = B.add_batch
def boom(*a, **k):
    raise RuntimeError("disk full")
B.add_batch = boom
try:
    out = S.ingest_gps(evs[:3])
    check("a failed position write still answers ok with the same count",
          out.get("ok") is True and out.get("accepted") == 3)
except Exception as e:
    check("a failed position write must not raise (%s)" % type(e).__name__, False)
finally:
    B.add_batch = real

print()
if fails:
    print("%d FAILED" % len(fails))
    sys.exit(1)
print("all ok")
