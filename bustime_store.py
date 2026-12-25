"""Bus timing, part 2: the tables. Timetable, which bus runs which service, positions, per-stop results.

Ported from the standalone tracker's bustrack/store.py (harshutxo/gps_tracker). What changed in the port:
  - Every table is server-only and prefixed bt_. None of it is a `records` row, so nothing here reaches a
    phone through /pull: positions alone are ~100,000 rows a day (the gpsevents lesson, test_gpshistory.py).
  - The SQL runs on sqlite, Turso and Postgres through sync_server.db(): `?` placeholders, ON CONFLICT
    instead of INSERT OR REPLACE/IGNORE, BIGINT for epoch milliseconds (Postgres INTEGER is 32-bit),
    DOUBLE PRECISION for coordinates (Postgres REAL is float4, about a metre off), no executemany, no
    rowcount, no row_factory: rows are tuples, so every SELECT names its columns.
  - Every write commits itself: sync_server.db() hands out a fresh sqlite connection per call, and an
    uncommitted write is invisible to the next one.
  - Registrations: callers pass sync_server.norm_reg; set_norm() installs it (sync_server does at import).

All instants are epoch milliseconds (UTC). Scheduled times are IST wall-clock HH:MM plus a day offset
from the departure date, which is how ITS and the office write them.
"""
import datetime as dt
import json

from bustime_engine import Ping, Stop

IST = dt.timezone(dt.timedelta(hours=5, minutes=30))

SCHEMA = (
    """CREATE TABLE IF NOT EXISTS bt_services(
        service_id TEXT PRIMARY KEY, route TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1,
        origin TEXT, dest TEXT, start TEXT)""",
    """CREATE TABLE IF NOT EXISTS bt_stops(
        service_id TEXT NOT NULL, seq INTEGER NOT NULL, name TEXT NOT NULL,
        lat DOUBLE PRECISION NOT NULL, lng DOUBLE PRECISION NOT NULL, sched TEXT NOT NULL,
        day INTEGER NOT NULL DEFAULT 0, kind TEXT NOT NULL DEFAULT 'boarding', point_id TEXT,
        PRIMARY KEY(service_id, seq))""",
    """CREATE TABLE IF NOT EXISTS bt_assignments(
        date TEXT NOT NULL, service_id TEXT NOT NULL, reg TEXT NOT NULL,
        source TEXT NOT NULL DEFAULT 'office', at BIGINT NOT NULL, PRIMARY KEY(date, service_id))""",
    """CREATE TABLE IF NOT EXISTS bt_pings(
        reg TEXT NOT NULL, at BIGINT NOT NULL, lat DOUBLE PRECISION NOT NULL, lng DOUBLE PRECISION NOT NULL,
        speed DOUBLE PRECISION, PRIMARY KEY(reg, at))""",
    """CREATE INDEX IF NOT EXISTS bt_pings_at ON bt_pings(at)""",
    """CREATE TABLE IF NOT EXISTS bt_stop_events(
        date TEXT NOT NULL, service_id TEXT NOT NULL, seq INTEGER NOT NULL, name TEXT NOT NULL,
        reg TEXT, sched_ms BIGINT NOT NULL, arrived_ms BIGINT, departed_ms BIGINT,
        delay_min DOUBLE PRECISION, status TEXT NOT NULL, left_early INTEGER NOT NULL DEFAULT 0,
        projected_delay_min DOUBLE PRECISION, updated BIGINT NOT NULL,
        PRIMARY KEY(date, service_id, seq))""",
    """CREATE TABLE IF NOT EXISTS bt_trip_state(
        date TEXT NOT NULL, service_id TEXT NOT NULL, data TEXT NOT NULL, updated BIGINT NOT NULL,
        PRIMARY KEY(date, service_id))""",
    """CREATE TABLE IF NOT EXISTS bt_reports_sent(date TEXT PRIMARY KEY, sent_at BIGINT NOT NULL)""",
    """CREATE TABLE IF NOT EXISTS bt_service_map(
        rb_id TEXT PRIMARY KEY, its_id TEXT NOT NULL, confirmed INTEGER NOT NULL DEFAULT 0, at BIGINT NOT NULL)""",
)

TABLES = ("bt_services", "bt_stops", "bt_assignments", "bt_pings", "bt_stop_events", "bt_trip_state", "bt_reports_sent",
          "bt_service_map")

EVENT_COLS = ("date", "service_id", "seq", "name", "reg", "sched_ms", "arrived_ms", "departed_ms",
              "delay_min", "status", "left_early", "projected_delay_min", "updated")
STOP_KEYS = ("seq", "name", "lat", "lng", "sched", "day", "kind", "point_id")

_norm = lambda s: (s or "").upper().replace(" ", "").replace("-", "")   # noqa: E731 -- replaced by set_norm


def set_norm(fn):
    """Use the server's registration key (sync_server.norm_reg) for every registration stored here."""
    global _norm
    _norm = fn


def norm_reg(s):
    return _norm(s)


def ensure_schema(c):
    for sql in SCHEMA:
        c.execute(sql)
    c.commit()


# ---------------------------------------------------------------- time

def now_ms():
    return int(dt.datetime.now(dt.timezone.utc).timestamp() * 1000)


def ist_ms(date_str, hhmm, day=0):
    d = dt.date.fromisoformat(date_str) + dt.timedelta(days=int(day))
    h, m = (int(x) for x in hhmm.split(":"))
    return int(dt.datetime(d.year, d.month, d.day, h, m, tzinfo=IST).timestamp() * 1000)


def ms_to_ist(ms, fmt="%H:%M"):
    if ms is None:
        return ""
    return dt.datetime.fromtimestamp(ms / 1000, IST).strftime(fmt)


def ist_date(ms):
    return dt.datetime.fromtimestamp(ms / 1000, IST).date().isoformat()


def today_ist():
    return dt.datetime.now(IST).date().isoformat()


# ---------------------------------------------------------------- schedule

def import_schedule(c, rows, meta=None):
    """Replace the stops of every service in rows. Services not in rows are left alone.
    meta: {service_id: {origin, dest, start}} -- the service's own first and last city and start time
    (HH:MM IST), which the first stop WITH COORDINATES may not be. Used to match redBus's services."""
    meta = meta or {}
    sids = sorted({r["service_id"] for r in rows})
    for sid in sids:
        route = next(r["route"] for r in rows if r["service_id"] == sid)
        m = meta.get(sid) or {}
        c.execute("INSERT INTO bt_services(service_id, route, origin, dest, start) VALUES(?,?,?,?,?) "
                  "ON CONFLICT(service_id) DO UPDATE SET route=excluded.route, active=1, origin=excluded.origin, "
                  "dest=excluded.dest, start=excluded.start", (sid, route, m.get("origin"), m.get("dest"), m.get("start")))
        c.execute("DELETE FROM bt_stops WHERE service_id=?", (sid,))
    for r in rows:
        c.execute("INSERT INTO bt_stops(service_id, seq, name, lat, lng, sched, day, kind, point_id) "
                  "VALUES(?,?,?,?,?,?,?,?,?)",
                  (r["service_id"], int(r["seq"]), r["stop"], float(r["lat"]), float(r["lng"]), r["time"],
                   int(r.get("day") or 0), r.get("kind") or "boarding", r.get("point_id")))
    c.commit()
    return len(sids)


def services(c):
    rows = c.execute("SELECT service_id, route, origin, dest, start FROM bt_services WHERE active=1 "
                     "ORDER BY service_id").fetchall()
    return [dict(zip(("service_id", "route", "origin", "dest", "start"), r)) for r in rows]


def stop_rows(c, service_id):
    """The stops of a service as written (no date): seq, name, lat, lng, sched, day, kind, point_id."""
    rows = c.execute("SELECT seq, name, lat, lng, sched, day, kind, point_id FROM bt_stops WHERE service_id=? "
                     "ORDER BY seq", (service_id,)).fetchall()
    return [dict(zip(STOP_KEYS, r)) for r in rows]


def timetable(c):
    """{service_id: its stop rows, as stop_rows gives them}: every service in ONE statement. On a remote
    database a statement is a network round trip, so whatever walks every service asks once, not per service."""
    out = {}
    for r in c.execute("SELECT service_id, seq, name, lat, lng, sched, day, kind, point_id FROM bt_stops "
                       "ORDER BY service_id, seq").fetchall():
        out.setdefault(r[0], []).append(dict(zip(STOP_KEYS, r[1:])))
    return out


def stops_on(rows, date):
    """A service's stop rows as the engine's stops, for the trip that departs on `date`."""
    return [Stop(r["seq"], r["name"], r["lat"], r["lng"], ist_ms(date, r["sched"], r["day"]),
                 boarding=r["kind"] != "dropping") for r in rows]


def service_stops(c, service_id, date):
    return stops_on(stop_rows(c, service_id), date)


# ---------------------------------------------------------------- assignments

def set_assignment(c, date, service_id, reg, source="office"):
    c.execute("INSERT INTO bt_assignments(date, service_id, reg, source, at) VALUES(?,?,?,?,?) "
              "ON CONFLICT(date, service_id) DO UPDATE SET reg=excluded.reg, source=excluded.source, at=excluded.at",
              (date, service_id, norm_reg(reg), source, now_ms()))
    c.commit()


def clear_assignment(c, date, service_id):
    c.execute("DELETE FROM bt_assignments WHERE date=? AND service_id=?", (date, service_id))
    c.commit()


def assignments(c, date):
    """{service_id: (reg, source)} for one departure date."""
    rows = c.execute("SELECT service_id, reg, source FROM bt_assignments WHERE date=?", (date,)).fetchall()
    return {r[0]: (r[1], r[2]) for r in rows}


# ---------------------------------------------------------------- positions

def add_pings(c, reg, pings):
    """pings: (at_ms, lat, lng, speed) tuples. A (reg, at) already stored is left as it is."""
    return add_batch(c, {reg: pings})


def add_batch(c, by_reg):
    """{reg: [(at_ms, lat, lng, speed), ...]} in a few multi-row INSERTs and ONE commit.
    Measured on this PC (sqlite, 40,000 events in 500 batches of 80): one statement and one commit per
    bus took 1,050 ms a batch against 12 ms for ingest without it. On a remote database every
    statement is a network round trip, so the rows go 150 to a statement (750 parameters, under
    sqlite's 999)."""
    vals = []
    for reg, pings in by_reg.items():
        reg = norm_reg(reg)
        for at, lat, lng, speed in pings:
            vals.append((reg, int(at), float(lat), float(lng), float(speed or 0)))
    for i in range(0, len(vals), 150):
        part = vals[i:i + 150]
        c.execute("INSERT INTO bt_pings(reg, at, lat, lng, speed) VALUES " + ",".join(["(?,?,?,?,?)"] * len(part))
                  + " ON CONFLICT(reg, at) DO NOTHING", [x for row in part for x in row])
    c.commit()
    return len(vals)


def pings_for(c, reg, lo, hi):
    rows = c.execute("SELECT at, lat, lng, speed FROM bt_pings WHERE reg=? AND at BETWEEN ? AND ? ORDER BY at",
                     (norm_reg(reg), int(lo), int(hi))).fetchall()
    return [Ping(r[0], r[1], r[2], r[3] or 0.0) for r in rows]


def regs_near(c, lat, lng, lo, hi, box_deg=0.01):
    """Registrations with a position inside a small box round (lat, lng) between lo and hi."""
    rows = c.execute("SELECT DISTINCT reg FROM bt_pings WHERE at BETWEEN ? AND ? AND lat BETWEEN ? AND ? "
                     "AND lng BETWEEN ? AND ? ORDER BY reg",
                     (int(lo), int(hi), lat - box_deg, lat + box_deg, lng - box_deg, lng + box_deg)).fetchall()
    return [r[0] for r in rows]


def prune_pings(c, older_than_ms):
    c.execute("DELETE FROM bt_pings WHERE at < ?", (int(older_than_ms),))
    c.commit()


# ---------------------------------------------------------------- results

def save_trip(c, date, service_id, reg, result, now):
    vals = [(date, service_id, r.seq, r.name, reg, r.sched_ms, r.arrived_ms, r.departed_ms, r.delay_min,
             r.status, int(r.left_early), r.projected_delay_min, now) for r in result.stops]
    # The trip's stops go in one statement (75 rows is 975 parameters, under sqlite's 999), not one each.
    for i in range(0, len(vals), 75):
        part = vals[i:i + 75]
        c.execute("INSERT INTO bt_stop_events(" + ", ".join(EVENT_COLS) + ") VALUES "
                  + ",".join(["(?,?,?,?,?,?,?,?,?,?,?,?,?)"] * len(part))
                  + " ON CONFLICT(date, service_id, seq) DO UPDATE SET "
                  + ", ".join("%s=excluded.%s" % (k, k) for k in EVENT_COLS[3:]), [x for row in part for x in row])
    # A stop removed from the timetable since the last run must not linger in the results.
    c.execute("DELETE FROM bt_stop_events WHERE date=? AND service_id=? AND updated<>?", (date, service_id, now))
    lp = result.last_ping
    state = {"reg": reg, "stale": result.stale, "finished": result.finished, "next_seq": result.next_seq,
             "current_delay_min": result.current_delay_min, "notes": result.notes,
             "last_ping": None if lp is None else {"ts": lp.ts, "lat": lp.lat, "lng": lp.lng, "speed": lp.speed}}
    c.execute("INSERT INTO bt_trip_state(date, service_id, data, updated) VALUES(?,?,?,?) "
              "ON CONFLICT(date, service_id) DO UPDATE SET data=excluded.data, updated=excluded.updated",
              (date, service_id, json.dumps(state), now))
    c.commit()


def trip_state(c, date, service_id):
    r = c.execute("SELECT data FROM bt_trip_state WHERE date=? AND service_id=?", (date, service_id)).fetchone()
    return json.loads(r[0]) if r else None


def trip_states(c, date):
    """{service_id: state} for every trip of one departure date, in one statement."""
    rows = c.execute("SELECT service_id, data FROM bt_trip_state WHERE date=?", (date,)).fetchall()
    return {r[0]: json.loads(r[1]) for r in rows}


def stop_events(c, date_from, date_to, service_id=None):
    q = "SELECT " + ", ".join(EVENT_COLS) + " FROM bt_stop_events WHERE date BETWEEN ? AND ?"
    args = [date_from, date_to]
    if service_id:
        q += " AND service_id=?"
        args.append(service_id)
    return [dict(zip(EVENT_COLS, r)) for r in c.execute(q + " ORDER BY date, service_id, seq", args).fetchall()]


# ---------------------------------------------------------------- daily report

def report_sent(c, date):
    return c.execute("SELECT 1 FROM bt_reports_sent WHERE date=?", (date,)).fetchone() is not None


def mark_report_sent(c, date, at):
    c.execute("INSERT INTO bt_reports_sent(date, sent_at) VALUES(?,?) "
              "ON CONFLICT(date) DO UPDATE SET sent_at=excluded.sent_at", (date, int(at)))
    c.commit()


# ---------------------------------------------------------------- redBus service -> ITS service

# confirmed: 1 the owner said same service, 0 suggested and waiting, -1 the owner said not the same
# (kept so the same pair is never suggested again).

def set_service_map(c, rb_id, its_id, confirmed=False):
    c.execute("INSERT INTO bt_service_map(rb_id, its_id, confirmed, at) VALUES(?,?,?,?) "
              "ON CONFLICT(rb_id) DO UPDATE SET its_id=excluded.its_id, confirmed=excluded.confirmed, at=excluded.at",
              (str(rb_id), str(its_id), 1 if confirmed else 0, now_ms()))
    c.commit()


def reject_service_map(c, rb_id, its_id):
    c.execute("INSERT INTO bt_service_map(rb_id, its_id, confirmed, at) VALUES(?,?,-1,?) "
              "ON CONFLICT(rb_id) DO UPDATE SET its_id=excluded.its_id, confirmed=-1, at=excluded.at",
              (str(rb_id), str(its_id), now_ms()))
    c.commit()


def clear_service_map(c, rb_id):
    c.execute("DELETE FROM bt_service_map WHERE rb_id=?", (str(rb_id),))
    c.commit()


def service_map(c):
    """{redBus service id: (ITS service id, confirmed)} -- rejected pairs left out."""
    return {r[0]: (r[1], r[2] == 1) for r in
            c.execute("SELECT rb_id, its_id, confirmed FROM bt_service_map WHERE confirmed >= 0").fetchall()}


def mapped_ids(c):
    """Every redBus id with a row of any state (suggested, confirmed or rejected)."""
    return {r[0] for r in c.execute("SELECT rb_id FROM bt_service_map").fetchall()}
