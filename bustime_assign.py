"""Bus timing, part 4: which bus runs each ITS service on a day.

In order, first found wins:
  office   set by the owner or a supervisor on the trip's row (an empty registration means "no bus ran")
  gate     the gate check: the driver picked the service at the bus (Garage Saathi's strongest record)
  redbus   redBus's assignment list (rbassign), the vehicle last observed for that service and day
  gps      exactly one bus standing within 300 m of the origin in the hour before departure, shown as a guess

The gate check and redBus speak redBus's service ids; the timetable speaks ITS's RouteTimeID. They are
linked by bt_service_map, and only a match the owner CONFIRMED is used. suggest_service_map() proposes
matches on origin city, destination city and start time (within 15 minutes, exactly one candidate).
This replaces the operator-agents Departures endpoint the standalone tracker waited for.
"""
import re

import bustime_store as B
from bustime_engine import haversine_m

MIN = 60000
GUESS_WINDOW_MS = 60 * MIN        # a bus standing at the origin in the hour before departure
GUESS_RADIUS_M = 300.0
STANDING_KPH = 5.0                # standing, not driving past (spec: "one bus standing at the origin")
MATCH_MIN = 15                    # redBus and ITS start times within this many minutes
GATE_BEFORE_MS = 6 * 3600000      # a gate check belongs to a departure 6 h after it ... (crew_trace.py uses the same)
GATE_AFTER_MS = 3 * 3600000       # ... or up to 3 h before it


def _city(s):
    return re.sub(r"[^a-z]", "", (s or "").lower())


def _minute(text):
    """'18:00', '6:00 PM', '06:00 pm' -> minutes after midnight, or None."""
    t = (text or "").strip().upper()
    m = re.match(r"^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?$", t)
    if not m:
        return None
    h, mi, ap = int(m.group(1)), int(m.group(2)), m.group(3)
    if ap:
        if not 1 <= h <= 12:
            return None
        h = h % 12 + (12 if ap == "PM" else 0)
    if h > 23 or mi > 59:
        return None
    return h * 60 + mi


def suggest_service_map(rbservices, meta):
    """[(redBus id, ITS id)] for every redBus service with exactly one ITS service on the same route
    starting within MATCH_MIN minutes. rbservices: {id: row}; meta: [{service_id, origin, dest, start}]."""
    out = []
    for rb_id, r in (rbservices or {}).items():
        o, d, t = _city(r.get("origin")), _city(r.get("dest")), _minute(r.get("startTime"))
        if not o or not d or t is None:
            continue
        hits = []
        for m in meta:
            mt = _minute(m.get("start"))
            if mt is None or _city(m.get("origin")) != o or _city(m.get("dest")) != d:
                continue
            gap = abs(mt - t) % 1440
            if min(gap, 1440 - gap) <= MATCH_MIN:
                hits.append(m["service_id"])
        if len(hits) == 1:
            out.append((rb_id, hits[0]))
    return out


def store_suggestions(c, rbservices):
    """Store new suggestions as unconfirmed. A redBus id with any row already (suggested, confirmed or
    rejected by the owner) is left alone. Returns how many were added."""
    have = B.mapped_ids(c)
    n = 0
    for rb_id, its_id in suggest_service_map(rbservices, B.services(c)):
        if rb_id not in have:
            B.set_service_map(c, rb_id, its_id, confirmed=False)
            n += 1
    return n


def _gps_guess(c, origin, dep_ms, now_ms, taken):
    lo, hi = dep_ms - GUESS_WINDOW_MS, min(now_ms, dep_ms)
    if now_ms < lo:
        return None
    near = []
    for reg in B.regs_near(c, origin.lat, origin.lng, lo, hi):
        if reg in taken:                       # already running another service that day (the tracker's rule)
            continue
        if any(p.speed <= STANDING_KPH and haversine_m(p.lat, p.lng, origin.lat, origin.lng) <= GUESS_RADIUS_M
               for p in B.pings_for(c, reg, lo, hi)):
            near.append(reg)
    return near[0] if len(near) == 1 else None


def resolve(c, date, now_ms, rows, timetable=None):
    """{ITS service id: (reg, source)} for one departure date, and stored in bt_assignments (an office entry
    is never overwritten). rows: Garage Saathi's stores as {name: {id: row}}: gatechecks, rbassign.
    timetable: B.timetable(c), when the caller has read it already."""
    timetable = B.timetable(c) if timetable is None else timetable
    current = B.assignments(c, date)
    confirmed = {rb: its for rb, (its, ok) in B.service_map(c).items() if ok}
    by_its = {}
    for rb, its in confirmed.items():
        by_its.setdefault(its, []).append(rb)
    gates = list((rows.get("gatechecks") or {}).values())
    assign = rows.get("rbassign") or {}
    out = {}
    # Every bus already named for a service that day, by any source but a guess; a guess may not take one.
    taken = {reg for reg, src in current.values() if reg and src != "gps"}
    for svc in B.services(c):
        sid = svc["service_id"]
        if sid in current and current[sid][1] == "office":
            out[sid] = current[sid]
            continue
        if not timetable.get(sid):
            continue
        first = B.stops_on(timetable[sid][:1], date)[0]
        dep = first.sched_ms
        rbs = by_its.get(sid, [])
        got = None
        cand = [g for g in gates if str(g.get("serviceId") or "") in rbs and g.get("regNo")
                and isinstance(g.get("startedAt"), (int, float))
                and dep - GATE_BEFORE_MS <= g["startedAt"] <= dep + GATE_AFTER_MS]
        if cand:
            g = min(cand, key=lambda g: abs(g["startedAt"] - dep))
            got = (B.norm_reg(g["regNo"]), "gate")
        if got is None:
            for rb in rbs:
                obs = [o for o in ((assign.get("as-%s-%s" % (rb, date)) or {}).get("obs") or []) if o.get("vehicleNo")]
                if obs:
                    got = (B.norm_reg(obs[-1]["vehicleNo"]), "redbus")
                    break
        if got is None:
            reg = _gps_guess(c, first, dep, now_ms, taken - {(current.get(sid) or ("",))[0]})
            if reg:
                got = (reg, "gps")
        if got is None and sid in current:
            got = current[sid]                 # an earlier answer whose evidence has since been pruned
        if got is None:
            continue
        out[sid] = got
        if got[0]:
            taken.add(got[0])
        if current.get(sid) != got:
            B.set_assignment(c, date, sid, got[0], got[1])
    return out
