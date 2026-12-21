"""Bus timing, part 3: load the timetable. Run by the owner, never by the server.

    python3 scripts/bustime-import.py check  --source site --pickups pickup-master.csv --cache services.json --out points.csv
    python3 scripts/bustime-import.py import --source site --pickups pickup-master.csv --cache services.json --overrides stop-coords.csv

`check` writes no data: it prints how many boarding and dropping points have coordinates. `import` replaces
the stops of every service it found that has at least two stops with coordinates, in running order, under 24
hours. It writes through sync_server.db(), so it goes to whatever DATABASE_URL or TURSO_URL is set in the
shell that runs it, and to a local sqlite file when neither is. Importing into production is the owner's call
(CLAUDE.md): hand over the command, do not run it.

Sources (ported from gps_tracker's __main__.py `its-check` / `its-import`):
  --source site  Mahalaxmi's booking site (bustime_b2c), until the ITS API key comes
  --source api   ITS's API through Mahalaxmi's relay (bustime_its): ITS_API_KEY, ITS_API_BASE, ITS_RELAY_KEY
  --pickups      ITS's Pickup Master export (office.mahalaxmibus.in > Company > Pickup Master), coordinates by name
  --overrides    point_id,name,lat,lng,skip  for missing or wrong coordinates, filled in by the office
"""
import argparse
import datetime as dt
import json
import os
import sys

import bustime_b2c as b2c
import bustime_its as its
import bustime_pickups as pickups

IST = dt.timezone(dt.timedelta(hours=5, minutes=30))


class ScheduleError(ValueError):
    pass


def _check_order(rows):
    """Every service's stops must run forward in time once each stop's day offset is counted."""
    by = {}
    for r in rows:
        by.setdefault(r["service_id"], []).append(r)
    for sid, rs in by.items():
        rs.sort(key=lambda r: r["seq"])
        prev = None
        for r in rs:
            mins = r["day"] * 1440 + int(r["time"][:-3]) * 60 + int(r["time"][-2:])
            if prev is not None and mins < prev:
                raise ScheduleError(f"service {sid}: stop {r['seq']} ({r['stop']}) is scheduled before the stop "
                                    "ahead of it; set its day column to 1 if it is after midnight")
            prev = mins


def loadable(rows, log=print):
    """Rows of the services whose times run forward (a trip over 24 hours cannot be ordered by clock time)
    and that have at least two stops with coordinates."""
    by = {}
    for r in rows:
        by.setdefault(r["service_id"], []).append(r)
    out = []
    for sid, rs in by.items():
        if len(rs) < 2:
            log(f"service {sid}: fewer than 2 stops with coordinates, left out")
            continue
        try:
            _check_order(rs)
        except ScheduleError as e:
            log(f"left out: {e}")
            continue
        out += rs
    return out


def service_meta(services):
    """{service_id: {origin, dest, start}}: the service's first and last city and its start time, HH:MM IST.
    The first stop with coordinates may not be the origin, so this is read off every point, not the loaded rows."""
    out = {}
    for rtid, svc in services.items():
        pts, start = its.service_points(svc)
        if not pts or start is None:
            continue
        rows = svc.get("rows") or [{}]
        out[str(rtid)] = {"origin": pts[0].get("city") or rows[0].get("FromCityName"),
                          "dest": pts[-1].get("city") or rows[-1].get("ToCityName"),
                          "start": "%02d:%02d" % ((start // 60) % 24, start % 60)}
    return out


def _services(args, log):
    date = args.date or (dt.datetime.now(IST).date() + dt.timedelta(days=1)).isoformat()
    pairs = [tuple(int(x) for x in p.split(":")) for p in args.pair] if args.pair else None
    if args.cache and os.path.exists(args.cache) and not args.refresh:
        with open(args.cache, encoding="utf-8") as f:
            services = json.load(f)
        for svc in services.values():          # JSON has no tuples: coordinates come back as lists
            svc["coords"] = {k: tuple(v) for k, v in (svc.get("coords") or {}).items()}
        log(f"{len(services)} services read from {args.cache} (--refresh to search again)")
        return services
    if args.source == "site":
        client = b2c.Client(log=log)
        log(f"searching mahalaxmibus.in for {date}")
        services = b2c.discover(client, date, log=log, pairs=pairs)
    else:
        client = its.client_from_env(os.environ)
        log(f"searching the ITS API for {date}")
        services = its.collect(client, date, pairs, log=log)
        log(f"{client.calls} ITS calls")
    if args.cache:
        with open(args.cache, "w", encoding="utf-8") as f:
            json.dump(services, f, ensure_ascii=False)
    return services


def main(argv=None, log=print):
    p = argparse.ArgumentParser(prog="bustime-import", description="Load the bus timing timetable")
    p.add_argument("cmd", choices=("check", "import"))
    p.add_argument("--source", choices=("api", "site"), default="site")
    p.add_argument("--date", help="search date, YYYY-MM-DD (default tomorrow, IST)")
    p.add_argument("--pair", action="append", help="only these city pairs, FROM:TO in ITS city ids")
    p.add_argument("--pickups", help="Pickup Master export (CSV)")
    p.add_argument("--overrides", help="stop-coordinates CSV: point_id,name,lat,lng,skip")
    p.add_argument("--cache", help="keep the search answers in this JSON file and reuse them")
    p.add_argument("--refresh", action="store_true", help="search again even if --cache exists")
    p.add_argument("--out", help="write every point and its status to this CSV")
    args = p.parse_args(argv)

    services = _services(args, log)
    lookup = None
    if args.pickups:
        pm = pickups.PickupMaster.read(args.pickups)
        lookup = pm.lookup
        log(f"Pickup Master: {sum(len(v) for v in pm.by_city.values())} points, "
            f"{len(pm.rejected)} left out as more than {pickups.MAX_KM:g} km from the rest of their city")
    rows, check = its.schedule_rows(services, its.read_overrides(args.overrides), lookup)
    if args.out:
        its.write_check_csv(args.out, check)
        log(f"every point written to {args.out}")
    log(json.dumps(its.coverage(check), indent=1))
    if args.cmd == "check":
        return 0

    rows = loadable(rows, log)
    meta = service_meta(services)
    import sync_server                         # only now: `check` must not need a database
    import bustime_store
    c = sync_server.db()
    try:
        n = bustime_store.import_schedule(c, rows, meta)
    finally:
        c.close()
    log(f"{n} services loaded, {len(rows)} stops")
    return 0


if __name__ == "__main__":
    for stream in (sys.stdout, sys.stderr):    # route names have "→"; Windows consoles default to cp1252
        try:
            stream.reconfigure(encoding="utf-8", errors="replace")
        except (AttributeError, ValueError):
            pass
    sys.exit(main())
