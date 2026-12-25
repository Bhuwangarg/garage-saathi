"""Bus timing, part 5: the 10-minute recompute, the answers the screens read, and the 09:00 IST mail.

Ported from the standalone tracker's tracker.py (recompute), report.py (otp, chronic stops, legs) and daily.py
(the mail), reshaped to the JSON in docs/v2/plan/bus-timing-ui.md section 0.2.

Rules that matter (docs/v2/plan/bus-timing-ux.md):
  - A trip with no bus, or a bus with no GPS at any stop, is listed and counted apart. It is never late and is
    never inside a percentage. An empty count is {ok: 0, n: 0}; the screen draws that as a dash, never 0 %.
  - A stop the track never came near is "missed", drawn as "No GPS at stop", never late.
  - A trip belongs to its departure date, even when it ends the next day.
  - The mail goes once a day, after 09:00 IST, for yesterday, to BUS_REPORT_TO. No recipients is a note, not
    an error. SMTP settings are claim_mail's (SMTP_HOST/PORT/USER/PASS); the sender is BUS_REPORT_FROM, else
    CLAIM_MAIL_FROM.
No live alerts (Bhuwan, 9 Dec 2026): only after two weeks of real data.
"""
import datetime as dt
import os
import re
import smtplib
import ssl
import statistics
from email.message import EmailMessage

import bustime_assign as A
import bustime_store as B
import claim_mail
from bustime_engine import MIN, Settings, evaluate_trip

MEASURED = {"on_time", "late", "early"}
FIX_DAYS = 14
REPORT_AT = "09:00"
REPORT_LATEST = "14:00"   # an overnight trip still running past this is mailed as "still on the road"


# ---------------------------------------------------------------- recompute

def trip_dates(now):
    """Departure dates whose trips can be on the road now, or about to leave: today and the two days before
    (an overnight Jaipur -> Varanasi bus that left yesterday is still on the road), and from 9 PM tomorrow, because a
    trip is worked out from 3 hours before its time (recompute). With today's date for the last one, a bus due out at
    00:25 was not on Now at 23:50, so nobody could see that it had no bus, nor give it one."""
    day = lambda ms: dt.datetime.fromtimestamp(ms / 1000, B.IST).date()
    today, last = day(now), day(now + 3 * 60 * MIN)
    return [(last - dt.timedelta(days=k)).isoformat() for k in range((last - today).days + 2, -1, -1)]


def recompute(c, date, now, settings=Settings(), only_live=True, timetable=None):
    """Evaluate every trip of `date`. Returns the number of trips evaluated."""
    timetable = B.timetable(c) if timetable is None else timetable
    asg = B.assignments(c, date)
    states = B.trip_states(c, date)
    done = 0
    for svc in B.services(c):
        sid = svc["service_id"]
        stops = B.stops_on(timetable.get(sid) or [], date)
        if not stops:
            continue
        reg = (asg.get(sid) or (None, None))[0] or None
        if only_live:
            if now < stops[0].sched_ms - 3 * 60 * MIN:
                continue                               # not started
            if now > stops[-1].sched_ms + 12 * 60 * MIN:
                state = states.get(sid)
                if state is not None and state.get("reg") == reg:
                    continue                           # long over and already final
        pings = B.pings_for(c, reg, stops[0].sched_ms - 3 * 60 * MIN, stops[-1].sched_ms + 12 * 60 * MIN) if reg else []
        res = evaluate_trip(stops, pings, now, settings)
        if not reg:
            res.notes = ["no bus confirmed for this trip"]
        B.save_trip(c, date, sid, reg, res, now)
        done += 1
    return done


def _ping_days(env):
    try:
        return max(1, int((env or {}).get("BUS_PING_DAYS") or 3))
    except ValueError:
        return 3


def tick(c, now, rows, mailer=None, env=None, defer_mail=False):
    """One scheduler run. rows: Garage Saathi's gatechecks, rbassign, rbservices as {name: {id: row}}.
    defer_mail: build the due report and hand it back as out["mail"] = (date, subject, body) instead of
    sending it, so the caller can send it after letting go of the server's lock, then mark it sent."""
    env = os.environ if env is None else env
    trips = 0
    timetable = B.timetable(c)
    for d in trip_dates(now):
        A.resolve(c, d, now, rows, timetable)
        trips += recompute(c, d, now, timetable=timetable)
    suggested = A.store_suggestions(c, rows.get("rbservices") or {})
    B.prune_pings(c, now - _ping_days(env) * 86400000)
    out = {"ok": True, "trips": trips, "suggested": suggested, "mailed": None, "mailNote": ""}
    mailer = mailer if mailer is not None else Mailer(env)
    date = report_due(c, now)
    if date is not None:
        if not mailer.configured:
            out["mailNote"] = "not sent: set BUS_REPORT_TO (and the SMTP settings) to mail the daily report"
        elif defer_mail:
            out["mail"] = (date,) + build_mail(c, date, now, env.get("BUS_BOARD_URL"))
        else:
            subject, body = build_mail(c, date, now, env.get("BUS_BOARD_URL"))
            mailer.send(subject, body)
            B.mark_report_sent(c, date, now)
            out["mailed"] = date
    return out


# ---------------------------------------------------------------- shapes for the screens

_REG_TXT = re.compile(r"^([A-Z]{2})(\d{1,2})([A-Z]{1,3})(\d{1,4})$")


def reg_text(reg):
    m = _REG_TXT.match(reg or "")
    return "%s%s %s %s" % m.groups() if m else (reg or None)


def _hm(ms):
    return B.ms_to_ist(ms) if ms is not None else None


def _stop(e):
    status = e["status"]
    pending = status in ("pending", "at_stop") and e["arrived_ms"] is None
    delay = e["projected_delay_min"] if pending else e["delay_min"]
    return {"seq": e["seq"], "name": e["name"], "kind": e.get("kind") or "boarding", "sched": e["sched_ms"],
            "arrived": e["arrived_ms"], "left": e["departed_ms"], "status": status, "delayMin": delay,
            "expected": (e["sched_ms"] + int(round(delay * MIN))) if pending and delay is not None else None}


def _trip(date, svc, evs, state, asg, now, settings, kinds):
    if not evs:
        return None
    sid = svc["service_id"]
    reg, source = asg.get(sid) or (None, None)
    reg = reg or None
    for e in evs:
        e["kind"] = kinds.get((sid, e["seq"]), "boarding")
    stops = [_stop(e) for e in evs]
    dep_e, arr_e = evs[0], evs[-1]
    measured = [e for e in evs if e["status"] in MEASURED]
    worst = max((e for e in measured if e["status"] != "early"), key=lambda e: e["delay_min"], default=None)
    nxt = next((s for s in stops if s["seq"] == state.get("next_seq")), None)
    lp = (state.get("last_ping") or {}).get("ts")
    if not reg:
        st = "nobus"
    elif state.get("finished"):
        st = "done"
    elif now > arr_e["sched_ms"] + 12 * 60 * MIN:
        # Over (the 12 h of recompute and now_board), and never heard at its last stop: what was measured stands. The
        # rules below are for a trip that may still be on the road: by them a bus lost on its way stayed "silent" for
        # good, and the Day list said "Not arrived yet", "Running" of a trip of the day before.
        st = "measured" if measured else "nogps"
    elif lp is None:
        st = "before" if now < dep_e["sched_ms"] else "nogps"
    elif dep_e["status"] not in MEASURED and now < dep_e["sched_ms"]:
        st = "before"
    elif state.get("stale"):
        st = "silent"
    elif not measured and now > arr_e["sched_ms"]:
        st = "nogps"
    elif dep_e["status"] not in MEASURED and now > dep_e["sched_ms"] + settings.on_time_min * MIN:
        # Pinging but not yet left the origin after its time (or pinging somewhere else): late by at least the
        # time gone, never "on time" because no stop has been reached yet (review, Important 1).
        st = "late"
        gone = round((now - dep_e["sched_ms"]) / MIN, 1)
        state["current_delay_min"] = max(dep_e["projected_delay_min"] or 0, gone)
    else:
        st = "late" if (state.get("current_delay_min") or 0) > settings.on_time_min else "ontime"
    return {
        "serviceId": sid, "route": svc["route"], "date": date, "depSched": dep_e["sched_ms"],
        "reg": reg, "regText": reg_text(reg), "source": source if reg or source == "office" else None,
        "originName": (dep_e["name"] or "").split(":")[0], "state": st,
        "delayMin": state.get("current_delay_min"), "lastPing": lp,
        # of a bus never heard from nothing is expected: the projection knows only that it is not there yet, so it said now
        "next": {"name": nxt["name"], "sched": nxt["sched"], "expected": nxt["expected"]} if nxt and lp is not None else None,
        "dep": {"status": dep_e["status"], "delayMin": dep_e["delay_min"]} if dep_e["status"] in MEASURED else None,
        "arr": {"status": arr_e["status"], "delayMin": arr_e["delay_min"]} if arr_e["status"] in MEASURED else None,
        "stopsOk": sum(1 for e in measured if e["status"] == "on_time"), "stopsMeasured": len(measured),
        "worst": {"name": worst["name"], "delayMin": worst["delay_min"]} if worst else None,
        "stops": stops, "lastStopSched": arr_e["sched_ms"],
    }


def _kinds(c):
    rows = c.execute("SELECT service_id, seq, kind FROM bt_stops").fetchall()
    return {(r[0], r[1]): ("dropping" if r[2] == "dropping" else "boarding") for r in rows}


def _computed_at(c):
    r = c.execute("SELECT MAX(updated) FROM bt_trip_state").fetchone()
    return r[0] if r else None


def trips_of(c, date, now, settings=Settings()):
    # Each table is read once for the date, not once per service: this is what the office waits for when it
    # opens On time, and asking per service was 265 round trips for 48 services (test_bustime_jobs RoundTrips).
    asg = B.assignments(c, date)
    kinds = _kinds(c)
    states = B.trip_states(c, date)
    events = {}
    for e in B.stop_events(c, date, date):
        events.setdefault(e["service_id"], []).append(e)
    out = [t for t in (_trip(date, svc, events.get(svc["service_id"]), states.get(svc["service_id"]) or {}, asg, now,
                             settings, kinds) for svc in B.services(c)) if t]
    out.sort(key=lambda t: (t["depSched"], t["serviceId"]))
    return out


def _count(ok, n):
    return {"ok": ok, "n": n}


def day_report(c, date, now, settings=Settings()):
    trips = trips_of(c, date, now, settings)
    with_bus = [t for t in trips if t["reg"]]
    # By the trip's own word, as the list under the count goes by it (leftOutKind in next/screens/ontime.js): a bus standing
    # at its origin after its time, or on its way to its first stop, has measured nothing yet and has GPS all the same.
    no_gps = [t for t in with_bus if t["state"] == "nogps" or (t["state"] == "done" and t["stopsMeasured"] == 0)]
    counted = [t for t in with_bus if t not in no_gps]
    deps = [t["dep"] for t in counted if t["dep"]]
    arrs = [t["arr"] for t in counted if t["arr"]]
    stops = [s for t in counted for s in t["stops"] if s["status"] in MEASURED]
    within = [a for a in arrs if a["status"] != "early" and a["delayMin"] is not None and a["delayMin"] <= 15]
    final = date < B.ist_date(now) and all(t["state"] in ("done", "nobus", "nogps") or now > t["lastStopSched"] + 12 * 60 * MIN
                                           for t in trips)
    return {"date": date, "computedAt": _computed_at(c), "final": bool(final), "services": len(B.services(c)),
            "headline": {
                "dep": _count(sum(1 for d in deps if d["status"] == "on_time"), len(deps)),
                "arr": _count(sum(1 for a in arrs if a["status"] == "on_time"), len(arrs)),
                "stops": _count(sum(1 for s in stops if s["status"] == "on_time"), len(stops)),
                "within15": _count(len(within), len(arrs)),
                "ran": len(trips), "noBus": len(trips) - len(with_bus), "noGps": len(no_gps),
                "stopsNotMeasured": sum(1 for t in counted for s in t["stops"] if s["status"] in ("missed", "unmeasured")),
                "leftEarly": sum(1 for t in counted for s in t["stops"] if s["status"] == "early")},
            "trips": trips}


def now_board(c, now, settings=Settings()):
    """Trips on the road now, or due to leave within the hour. Finished trips leave the list."""
    live, upcoming = [], []
    for d in trip_dates(now):
        for t in trips_of(c, d, now, settings):
            if t["state"] == "done":
                continue
            if t["depSched"] > now + 60 * MIN:
                upcoming.append(t["depSched"])
                continue
            last = t["lastStopSched"] + (0 if not t["reg"] else 12 * 60 * MIN)
            if now > last:
                continue
            live.append(t)
    if not upcoming:                                   # tomorrow's first departure, for the empty state
        today = B.ist_date(now)
        tomorrow = (dt.date.fromisoformat(today) + dt.timedelta(days=1)).isoformat()
        timetable = B.timetable(c)
        for svc in B.services(c):
            first = (timetable.get(svc["service_id"]) or [None])[0]
            if first:
                upcoming.append(B.ist_ms(tomorrow, first["sched"], first["day"]))
                leaves = B.ist_ms(today, first["sched"], first["day"])
                if leaves > now + 60 * MIN:
                    upcoming.append(leaves)
    return {"computedAt": _computed_at(c), "services": len(B.services(c)),
            "nextDep": min(upcoming) if upcoming else None, "trips": live}


# ---------------------------------------------------------------- what to fix

def chronic_stops(events, min_days=3, late_share=0.6, on_time_min=5.0):
    """Stops late on most days. If the delay is steady the timetable is wrong there (suggest the median actual
    time); if it varies, the cause is on the ground and the stop goes to operations."""
    evs = [e for e in events if e["status"] in MEASURED]
    by = {}
    for e in evs:
        by.setdefault((e["service_id"], e["seq"]), []).append(e)
    out = []
    for (sid, seq), es in by.items():
        if len(es) < min_days:
            continue
        delays = [e["delay_min"] for e in es]
        late = sum(1 for d in delays if d > on_time_min)
        if late / len(es) < late_share:
            continue
        med = statistics.median(delays)
        q = statistics.quantiles(delays, n=4) if len(delays) >= 4 else [min(delays), med, max(delays)]
        spread = q[-1] - q[0]
        sched = es[-1]["sched_ms"]
        steady = spread <= max(10.0, 0.5 * abs(med))
        out.append({"service_id": sid, "seq": seq, "stop": es[-1]["name"], "days": len(es), "late_days": late,
                    "median_delay": round(med, 1), "spread": round(spread, 1), "sched": B.ms_to_ist(sched),
                    "suggested": B.ms_to_ist(sched + int(round(med)) * MIN) if steady else None})
    out.sort(key=lambda r: (-r["late_days"] / r["days"], -r["median_delay"]))
    return out


def legs(events, min_days=3):
    """Per pair of consecutive stops: scheduled minutes against the median actual minutes."""
    trips = {}
    for e in events:
        trips.setdefault((e["date"], e["service_id"]), {})[e["seq"]] = e
    runs = {}
    for (d, sid), by_seq in trips.items():
        seqs = sorted(by_seq)
        for s0, s1 in zip(seqs, seqs[1:]):
            a, b = by_seq[s0], by_seq[s1]
            leave = a["departed_ms"] or a["arrived_ms"]
            if leave is None or b["arrived_ms"] is None:
                continue
            runs.setdefault((sid, s0, s1), {"from": a["name"], "to": b["name"],
                                            "sched": (b["sched_ms"] - a["sched_ms"]) / MIN, "actual": []}
                            )["actual"].append((b["arrived_ms"] - leave) / MIN)
    out = []
    for (sid, s0, s1), r in runs.items():
        if len(r["actual"]) < min_days:
            continue
        med = statistics.median(r["actual"])
        out.append({"service_id": sid, "from": r["from"], "to": r["to"], "days": len(r["actual"]),
                    "sched_min": round(r["sched"]), "median_min": round(med), "gap_min": round(med - r["sched"])})
    out.sort(key=lambda r: -abs(r["gap_min"]))
    return out


def _start_hm(text):
    m = A._minute(text)
    return None if m is None else "%02d:%02d" % (m // 60, m % 60)


def fix_report(c, today, now, rbservices=None, settings=Settings()):
    start = (dt.date.fromisoformat(today) - dt.timedelta(days=FIX_DAYS - 1)).isoformat()
    svc = {s["service_id"]: s for s in B.services(c)}
    first = {sid: rows[0]["sched"] for sid, rows in B.timetable(c).items() if sid in svc}
    events = B.stop_events(c, start, today)
    days = {e["date"] for e in events if e["status"] in MEASURED}
    stops = [{"serviceId": x["service_id"], "route": svc.get(x["service_id"], {}).get("route", ""),
              "dep": first.get(x["service_id"]), "stop": x["stop"], "sched": x["sched"], "lateDays": x["late_days"],
              "days": x["days"], "medianMin": x["median_delay"], "spreadMin": x["spread"],
              "action": "retime" if x["suggested"] else "ops", "suggested": x["suggested"]}
             for x in chronic_stops(events, on_time_min=settings.on_time_min)]
    lg = [{"serviceId": x["service_id"], "route": svc.get(x["service_id"], {}).get("route", ""),
           "dep": first.get(x["service_id"]), "from": x["from"], "to": x["to"], "days": x["days"],
           "schedMin": x["sched_min"], "actualMin": x["median_min"], "gapMin": x["gap_min"]}
          for x in legs(events)]
    rb = rbservices or {}
    matches = []
    for rb_id, (its_id, ok) in sorted(B.service_map(c).items()):
        if ok:
            continue
        r = rb.get(rb_id) or {}
        s = svc.get(its_id) or {}
        matches.append({"rbId": rb_id, "itsId": its_id,
                        "rbName": r.get("label") or r.get("serviceNo") or rb_id,
                        "itsName": s.get("route") or its_id,
                        "rbStart": _start_hm(r.get("startTime")),
                        "itsStart": s.get("start") or first.get(its_id)})
    return {"from": start, "to": today, "computedAt": _computed_at(c), "daysMeasured": len(days),
            "stops": stops, "legs": lg, "matches": matches}


# ---------------------------------------------------------------- the daily mail

def _d(x):
    if x is None:
        return "-"
    x = round(x)
    return "on time" if x == 0 else ("%d min late" % x if x > 0 else "%d min early" % -x)


def _pct(cnt):
    return "-" if not cnt["n"] else "%g%%" % round(100.0 * cnt["ok"] / cnt["n"], 1)


def build_mail(c, date, now, board_url=None, settings=Settings()):
    """(subject, plain-text body) for trips that departed on `date`."""
    rep = day_report(c, date, now, settings)
    h = rep["headline"]
    trips = rep["trips"]
    late = [t for t in trips if t["reg"] and t["stopsMeasured"] and (
        ((t["dep"] or {}).get("delayMin") or 0) > settings.on_time_min
        or ((t["arr"] or {}).get("delayMin") or 0) > settings.on_time_min
        or any(s["status"] == "early" for s in t["stops"]))]
    late.sort(key=lambda t: -max((t["dep"] or {}).get("delayMin") or 0, (t["arr"] or {}).get("delayMin") or 0))
    no_bus = [t for t in trips if not t["reg"]]
    no_gps = [t for t in trips if t["reg"] and not t["stopsMeasured"]]
    running = [t for t in trips if t["reg"] and t["stopsMeasured"] and t["state"] not in ("done", "nobus", "nogps")
               and now <= t["lastStopSched"] + 12 * 60 * MIN]
    day = dt.date.fromisoformat(date).strftime("%a %d %b")
    lines = ["Bus timings, %s" % day, "",
             "Departures on time: %s of %d" % (_pct(h["dep"]), h["dep"]["n"]),
             "Arrivals on time: %s of %d (within 15 min: %s)" % (_pct(h["arr"]), h["arr"]["n"], _pct(h["within15"])),
             "All stops on time: %s of %d stops" % (_pct(h["stops"]), h["stops"]["n"]),
             "Left a boarding stop early: %d" % h["leftEarly"],
             "'On time' = within %g min of the timetable. Trips with no bus or no GPS are not counted." % settings.on_time_min,
             ""]
    if late:
        lines.append("Late or early trips (%d):" % len(late))
        for t in late:
            bits = ["dep %s" % _d((t["dep"] or {}).get("delayMin")), "arr %s" % _d((t["arr"] or {}).get("delayMin"))]
            if t["worst"] and (t["worst"]["delayMin"] or 0) > settings.on_time_min:
                bits.append("worst %s %s" % (t["worst"]["name"], _d(t["worst"]["delayMin"])))
            early = sum(1 for s in t["stops"] if s["status"] == "early")
            if early:
                bits.append("left %d stop(s) early" % early)
            lines.append("- %s %s (%s), %s: %s" % (_hm(t["depSched"]), t["route"], t["serviceId"], t["regText"],
                                                    ", ".join(bits)))
    else:
        lines.append("No late or early trips." if trips else "No trips recorded for this day.")
    if running:
        lines += ["", "Still on the road when this was sent (%d), their last stops are not in the figures: " % len(running)
                  + ", ".join("%s %s (%s)" % (t["route"], _hm(t["depSched"]), t["regText"]) for t in running[:10])]
    if no_bus:
        lines += ["", "No bus confirmed (%d): " % len(no_bus) + ", ".join(
            "%s %s" % (t["route"], _hm(t["depSched"])) for t in no_bus[:10]) + (" ..." if len(no_bus) > 10 else "")]
    if no_gps:
        lines += ["", "Bus known but no GPS at any stop (%d): " % len(no_gps)
                  + ", ".join("%s (%s)" % (t["regText"], t["route"]) for t in no_gps[:10])]
    fx = fix_report(c, date, now, settings=settings)
    ops = [x for x in fx["stops"] if x["action"] == "ops"][:5]
    tt = [x for x in fx["stops"] if x["action"] == "retime"][:5]
    if ops or tt:
        lines += ["", "Late on most days (%s to %s):" % (fx["from"], fx["to"])]
        for x in ops:
            lines.append("- %s (%s): late %d/%d days, median %g min, varies by %g min. Find the cause on the late days."
                         % (x["stop"], x["serviceId"], x["lateDays"], x["days"], x["medianMin"], x["spreadMin"]))
        for x in tt:
            lines.append("- %s (%s): late %d/%d days by about %g min every time. Timetable: %s -> %s?"
                         % (x["stop"], x["serviceId"], x["lateDays"], x["days"], x["medianMin"], x["sched"], x["suggested"]))
    if board_url:
        lines += ["", "Detail: open Garage Saathi, Fleet > Buses > On time: %s" % board_url.rstrip("/")]
    subject = "Bus timings %s: departures %s on time, arrivals %s, %d late" % (day, _pct(h["dep"]), _pct(h["arr"]), len(late))
    return subject, "\n".join(lines) + "\n"


class Mailer:
    """claim_mail's SMTP settings; sender BUS_REPORT_FROM or CLAIM_MAIL_FROM; recipients BUS_REPORT_TO (comma-separated).
    The password is read when the mailer is made and handed only to smtplib."""

    def __init__(self, env=None):
        env = os.environ if env is None else env
        cfg = claim_mail.config(env)
        self.host, self.port, self.user, self.password = cfg["host"], cfg["port"], cfg["user"], cfg["password"]
        self.sender = (env.get("BUS_REPORT_FROM") or "").strip() or cfg["sender"]
        self.to = [a.strip() for a in (env.get("BUS_REPORT_TO") or "").split(",") if a.strip()]

    @property
    def configured(self):
        return bool(self.host and self.sender and self.to)

    def send(self, subject, body):
        m = EmailMessage()
        m["Subject"], m["From"], m["To"] = subject, self.sender, ", ".join(self.to)
        m.set_content(body)
        ctx = ssl.create_default_context()
        if self.port == 465:
            with smtplib.SMTP_SSL(self.host, self.port, context=ctx, timeout=30) as s:
                self._login_send(s, m)
        else:
            with smtplib.SMTP(self.host, self.port, timeout=30) as s:
                s.starttls(context=ctx)
                self._login_send(s, m)

    def _login_send(self, s, m):
        if self.user:
            s.login(self.user, self.password)
        s.send_message(m)


def report_due(c, now, at=REPORT_AT, latest=REPORT_LATEST):
    """Yesterday's date (IST) once the clock is past `at`, every one of its trips is over, and it has not been
    sent; or past `latest` whatever is still running (the mail then lists those trips). Else None.
    An overnight Jaipur -> Varanasi bus is still on the road at 09:00; mailing then would drop its arrival
    from the figures for good, since the next mail covers the next day (review, Important 2)."""
    t = dt.datetime.fromtimestamp(now / 1000, B.IST)
    h, m = (int(x) for x in at.split(":"))
    if (t.hour, t.minute) < (h, m):
        return None
    date = (t.date() - dt.timedelta(days=1)).isoformat()
    if B.report_sent(c, date):
        return None
    lh, lm = (int(x) for x in latest.split(":"))
    if (t.hour, t.minute) < (lh, lm) and not day_report(c, date, now)["final"]:
        return None
    return date
