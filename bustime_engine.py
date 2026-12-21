"""Bus timing, part 1: turn one trip's schedule and its bus's GPS track into what happened at every stop.

Ported unchanged in behaviour from the standalone tracker (harshutxo/gps_tracker, bustrack/geo.py and
bustrack/engine.py), which ran the Jaipur-Varanasi pilot on 11-12 Dec 2026. Design:
docs/superpowers/specs/2026-12-21-bus-timing-design.md. Standard library only.

The engine is a pure function: same schedule + same pings -> same answer. It keeps no state,
so the whole day can be recomputed whenever a new ping arrives or a schedule is corrected.

What is measured at each stop (the IndiGo idea: departure from the origin and arrival at the
destination are the two numbers that count, every stop in between is a checkpoint):
  - origin:        the time the bus LEAVES the stop circle (departure)
  - other stops:   the time the bus ENTERS the stop circle (arrival)
Leaving a boarding stop before its scheduled time is flagged separately ("left early"):
passengers who came on time miss the bus, which is worse than being late.
"""
import math
from dataclasses import dataclass, field
from typing import List, Optional

# ---- distances on the ground, and where a GPS track crosses a stop's circle ----
EARTH_M = 6371000.0


def haversine_m(lat1, lng1, lat2, lng2):
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * EARTH_M * math.asin(min(1.0, math.sqrt(a)))


def _xy(lat, lng, lat0, lng0):
    """Metres east/north of (lat0, lng0). Exact enough over one GPS interval (a few km)."""
    x = math.radians(lng - lng0) * EARTH_M * math.cos(math.radians(lat0))
    y = math.radians(lat - lat0) * EARTH_M
    return x, y


def segment_hit(a, b, stop, radius_m):
    """Where the straight line a->b enters and leaves the circle of radius_m round stop.

    a, b and stop are (lat, lng). Returns (t_entry, t_exit) as fractions of the
    segment, clamped to [0, 1], or None if the segment never comes within radius_m.
    t_exit == 1 means b is still inside the circle.
    """
    ax, ay = _xy(a[0], a[1], stop[0], stop[1])
    bx, by = _xy(b[0], b[1], stop[0], stop[1])
    dx, dy = bx - ax, by - ay
    seg2 = dx * dx + dy * dy
    if seg2 < 1e-6:                                  # the bus did not move
        if ax * ax + ay * ay <= radius_m * radius_m:
            return 0.0, 1.0
        return None
    t_close = max(0.0, min(1.0, -(ax * dx + ay * dy) / seg2))
    cx, cy = ax + t_close * dx, ay + t_close * dy
    d2 = cx * cx + cy * cy
    if d2 > radius_m * radius_m:
        return None
    # Solve |a + t(b-a)| = r for the two crossings of the circle.
    half = math.sqrt(max(0.0, radius_m * radius_m - d2)) / math.sqrt(seg2)
    t_raw = -(ax * dx + ay * dy) / seg2
    t_in = max(0.0, t_raw - half)
    t_out = min(1.0, t_raw + half)
    if t_in > 1.0 or t_out < 0.0:
        return None
    return t_in, t_out


# ---- the engine ----
MIN = 60_000


@dataclass
class Settings:
    radius_m: float = 300.0          # a bus within this distance of a stop is "at" the stop
    on_time_min: float = 5.0         # |delay| up to this many minutes counts as on time
    early_tol_min: float = 2.0       # leaving a boarding stop more than this early is flagged
    max_early_min: float = 120.0     # a stop is not matched if the bus is there this much ahead of schedule
    stale_min: float = 15.0          # no ping for this long: the bus is "GPS silent"
    road_factor: float = 1.3         # road km per straight-line km
    max_speed_kph: float = 60.0      # used for the "cannot possibly be earlier than" bound


@dataclass
class Stop:
    seq: int
    name: str
    lat: float
    lng: float
    sched_ms: int
    boarding: bool = True            # passengers get on here; leaving early only matters at such stops


@dataclass
class Ping:
    ts: int
    lat: float
    lng: float
    speed: float = 0.0


@dataclass
class StopResult:
    seq: int
    name: str
    sched_ms: int
    arrived_ms: Optional[int] = None
    departed_ms: Optional[int] = None
    missed: bool = False             # a later stop was reached but the track never came near this one
    measured_ms: Optional[int] = None
    delay_min: Optional[float] = None
    left_early: bool = False
    status: str = "pending"          # pending | at_stop | on_time | late | early | missed
    projected_ms: Optional[int] = None
    projected_delay_min: Optional[float] = None


@dataclass
class TripResult:
    stops: List[StopResult]
    last_ping: Optional[Ping] = None
    stale: bool = False
    current_delay_min: Optional[float] = None
    next_seq: Optional[int] = None
    finished: bool = False
    notes: List[str] = field(default_factory=list)


def _lerp(a, b, t):
    return int(round(a + (b - a) * t))


def evaluate_trip(stops: List[Stop], pings: List[Ping], now_ms: int, s: Settings = Settings()) -> TripResult:
    stops = sorted(stops, key=lambda x: x.seq)
    res = [StopResult(st.seq, st.name, st.sched_ms) for st in stops]
    n = len(stops)
    if not n:
        return TripResult([])
    lo = stops[0].sched_ms - 3 * 60 * MIN
    hi = stops[-1].sched_ms + 12 * 60 * MIN
    track = sorted((p for p in pings if lo <= p.ts <= min(hi, now_ms)), key=lambda p: p.ts)

    cur = None        # index of the stop the bus is inside right now
    nxt = 0           # first stop not yet reached

    def can_match(j, ts):
        return stops[j].sched_ms - ts <= s.max_early_min * MIN

    def reach(j, t_in_ms):
        nonlocal nxt
        for k in range(nxt, j):
            if res[k].arrived_ms is None:
                res[k].missed = True
        res[j].arrived_ms = t_in_ms

    if track:
        p0 = track[0]
        for j in range(n):
            if not can_match(j, p0.ts):
                break
            if haversine_m(p0.lat, p0.lng, stops[j].lat, stops[j].lng) <= s.radius_m:
                if j == 0:                       # parked at the origin before the trip
                    reach(0, p0.ts)
                    cur = 0
                break

    for a, b in zip(track, track[1:]):
        pa, pb = (a.lat, a.lng), (b.lat, b.lng)
        if cur is not None:
            st = stops[cur]
            if haversine_m(b.lat, b.lng, st.lat, st.lng) <= s.radius_m:
                continue
            hit = segment_hit(pa, pb, (st.lat, st.lng), s.radius_m)
            t_out = hit[1] if hit else 0.0
            res[cur].departed_ms = _lerp(a.ts, b.ts, t_out)
            nxt, cur = cur + 1, None
        j = nxt
        while j < n and can_match(j, b.ts):
            st = stops[j]
            hit = segment_hit(pa, pb, (st.lat, st.lng), s.radius_m)
            if hit is None:
                j += 1
                continue
            t_in, t_out = hit
            reach(j, _lerp(a.ts, b.ts, t_in))
            if haversine_m(b.lat, b.lng, st.lat, st.lng) <= s.radius_m:
                cur = j                          # still at the stop
                nxt = j
                break
            res[j].departed_ms = _lerp(a.ts, b.ts, t_out)   # drove straight through
            nxt = j + 1
            j += 1

    # Measure each stop.
    for i, r in enumerate(res):
        origin = i == 0
        r.measured_ms = r.departed_ms if origin else r.arrived_ms
        if r.departed_ms is not None and i < n - 1 and stops[i].boarding and r.departed_ms < r.sched_ms - s.early_tol_min * MIN:
            r.left_early = True
        if r.measured_ms is not None:
            r.delay_min = round((r.measured_ms - r.sched_ms) / MIN, 1)
            if r.left_early:
                r.status = "early"
            elif r.delay_min > s.on_time_min:
                r.status = "late"
            else:
                r.status = "on_time"
        elif r.missed:
            r.status = "missed"
        elif origin and r.arrived_ms is not None:
            r.status = "at_stop"

    out = TripResult(res)
    out.last_ping = track[-1] if track else None
    out.stale = out.last_ping is None or (now_ms - out.last_ping.ts) > s.stale_min * MIN
    done = [r for r in res if r.delay_min is not None]
    if done:
        out.current_delay_min = done[-1].delay_min
    out.finished = res[-1].arrived_ms is not None
    pending = [i for i, r in enumerate(res) if r.measured_ms is None and not r.missed]
    if not out.finished and pending:
        out.next_seq = res[pending[0]].seq
        _project(stops, res, pending, out, now_ms, s)
    if not track and now_ms > stops[0].sched_ms:
        out.notes.append("no GPS from this bus since the trip was due to start")
    return out


def _project(stops, res, pending, out, now_ms, s):
    """Expected arrival at every stop not yet reached.

    A bus rarely makes up lost time, so the delay it carries now is assumed to carry on;
    and it can never arrive sooner than the distance left at max_speed_kph allows.
    """
    carried = max(out.current_delay_min or 0.0, 0.0)
    if out.last_ping is not None:
        here = (out.last_ping.lat, out.last_ping.lng)
        t0 = max(now_ms, out.last_ping.ts)
    else:
        here, t0 = None, now_ms
    dist = 0.0
    prev = here
    for i in pending:
        st = stops[i]
        if prev is not None:
            dist += haversine_m(prev[0], prev[1], st.lat, st.lng) * s.road_factor
        prev = (st.lat, st.lng)
        floor_ms = t0 + int(dist / (s.max_speed_kph * 1000 / 60) * MIN) if here is not None else t0
        if i == 0:                                   # origin: the bus departs no earlier than scheduled
            floor_ms = max(floor_ms, now_ms)
        proj = max(st.sched_ms + int(carried * MIN), floor_ms)
        res[i].projected_ms = proj
        res[i].projected_delay_min = round((proj - st.sched_ms) / MIN, 1)
