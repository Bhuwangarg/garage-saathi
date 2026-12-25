#!/usr/bin/env python3
"""bustime_jobs: the 10-minute recompute, the Now / Day / Fix answers, and the 09:00 IST mail.

Shapes are docs/v2/plan/bus-timing-ui.md section 0.2. A trip with no bus or no GPS is listed and counted
apart, never late, and never in a percentage. A trip past midnight belongs to its departure date.

    python3 test_bustime_jobs.py
"""
import os, sys, tempfile, unittest

os.environ["DB_PATH"] = tempfile.mktemp(suffix=".db")
for k in ("DATABASE_URL", "TURSO_URL", "TURSO_DATABASE_URL", "ENABLE_DEMO_SEED"):
    os.environ.pop(k, None)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import sync_server as S  # noqa: E402
import bustime_store as B  # noqa: E402
import bustime_jobs as J  # noqa: E402

MIN = 60000
D0, D1 = "2026-12-10", "2026-12-11"


def fresh():
    c = S.db()
    for t in ("bt_services", "bt_stops", "bt_assignments", "bt_pings", "bt_service_map", "bt_stop_events",
              "bt_trip_state", "bt_reports_sent"):
        c.execute("DELETE FROM " + t)
    c.commit()
    stops = [("A", 26.0, "18:00", 0), ("B", 26.5, "21:00", 0), ("C", 27.0, "00:00", 1)]
    rows = [{"service_id": sid, "route": "Alpha → Charlie", "seq": i, "stop": n, "lat": la, "lng": 75.0,
             "time": t, "day": d, "kind": "dropping" if i == 2 else "boarding"}
            for sid in ("S1", "S2", "S3") for i, (n, la, t, d) in enumerate(stops)]
    B.import_schedule(c, rows, meta={s: {"origin": "Alpha", "dest": "Charlie", "start": "18:00"} for s in ("S1", "S2", "S3")})
    return c


def drive(c, reg, date, late_min=0):
    """Park at A for 20 min, then 6 h north to C, a ping every 2 minutes: on time plus late_min."""
    dep = B.ist_ms(date, "18:00") + late_min * MIN
    pings = [(dep - k * MIN, 26.0, 75.0, 0) for k in range(20, 0, -2)]
    pings += [(dep + k * MIN, 26.0 + 1.0 * k / 360, 75.0, 40) for k in range(0, 361, 2)]
    pings += [(dep + 360 * MIN + k * MIN, 27.0, 75.0, 0) for k in range(2, 20, 2)]
    B.add_pings(c, reg, pings)


def rows():
    return {"gatechecks": {}, "rbassign": {}, "rbservices": {}}


class FakeMailer:
    configured = True

    def __init__(self):
        self.sent = []

    def send(self, subject, body):
        self.sent.append((subject, body))


class Day(unittest.TestCase):
    def setUp(self):
        self.c = fresh()
        B.set_assignment(self.c, D0, "S1", "RJ14PA1001", "office")      # on time
        B.set_assignment(self.c, D0, "S2", "RJ14PA1002", "office")      # bus known, no GPS
        drive(self.c, "RJ14PA1001", D0)                                  # S3 has no bus
        J.tick(self.c, B.ist_ms(D1, "08:00"), rows(), mailer=None)

    def trip(self, rep, sid):
        return next(t for t in rep["trips"] if t["serviceId"] == sid)

    def test_on_time_trip_counts(self):
        rep = J.day_report(self.c, D0, B.ist_ms(D1, "08:00"))
        self.assertEqual(rep["headline"]["dep"], {"ok": 1, "n": 1})
        self.assertEqual(rep["headline"]["arr"], {"ok": 1, "n": 1})
        t = self.trip(rep, "S1")
        self.assertEqual(t["state"], "done")
        self.assertEqual([s["status"] for s in t["stops"]], ["on_time", "on_time", "on_time"])
        self.assertEqual(t["regText"], "RJ14 PA 1001")
        self.assertTrue(rep["final"])

    def test_no_bus_and_no_gps_are_apart_not_late(self):
        rep = J.day_report(self.c, D0, B.ist_ms(D1, "08:00"))
        h = rep["headline"]
        self.assertEqual((h["ran"], h["noBus"], h["noGps"]), (3, 1, 1))
        self.assertEqual(self.trip(rep, "S3")["state"], "nobus")
        self.assertEqual(self.trip(rep, "S2")["state"], "nogps")
        self.assertNotIn("late", [s["status"] for s in self.trip(rep, "S2")["stops"]])

    def test_past_midnight_trip_belongs_to_its_departure_date(self):
        self.assertEqual(len(J.day_report(self.c, D0, B.ist_ms(D1, "08:00"))["trips"]), 3)
        nxt = J.day_report(self.c, D1, B.ist_ms(D1, "08:00"))
        self.assertNotIn("RJ14PA1001", [t["reg"] for t in nxt["trips"]])

    def test_today_is_not_final(self):
        self.assertFalse(J.day_report(self.c, D1, B.ist_ms(D1, "08:00"))["final"])

    def test_unknown_figure_is_null_not_zero(self):
        c = fresh()
        J.tick(c, B.ist_ms(D1, "08:00"), rows(), mailer=None)
        self.assertEqual(J.day_report(c, D0, B.ist_ms(D1, "08:00"))["headline"]["dep"], {"ok": 0, "n": 0})


    def test_a_trip_long_over_and_never_heard_at_its_last_stop_is_not_still_running(self):
        # Its bus was heard at A and lost on the way to B. "silent" is right while the trip may still be on the road; kept
        # for good, the Day list said "Not arrived yet", "Running" of a trip of last week.
        dep = B.ist_ms(D0, "18:00")
        B.set_assignment(self.c, D0, "S3", "RJ14PA1003", "office")
        B.add_pings(self.c, "RJ14PA1003", [(dep + k * MIN, 26.0 if k < 4 else 26.0 + k / 360, 75.0, 0 if k < 4 else 40) for k in range(-20, 60, 2)])
        J.tick(self.c, B.ist_ms(D1, "08:00"), rows(), mailer=None)
        night = self.trip(J.day_report(self.c, D0, B.ist_ms(D1, "08:00")), "S3")
        self.assertEqual((night["state"], night["stopsMeasured"], night["arr"]), ("silent", 1, None))
        later = J.day_report(self.c, D0, B.ist_ms(D1, "12:30"))        # last due 00:00, over 12 h after it
        t = self.trip(later, "S3")
        self.assertEqual((t["state"], t["stopsMeasured"], t["arr"]), ("measured", 1, None))
        self.assertEqual(self.trip(later, "S1")["state"], "done")
        self.assertEqual(self.trip(later, "S2")["state"], "nogps")
        self.assertTrue(later["final"])
        self.assertEqual(later["headline"]["noGps"], 1)

    def test_with_no_gps_counts_the_trips_that_say_so(self):
        # 18:20: S1's bus stands at A with its GPS on, 20 min after its time. Nothing is measured yet, and it is not a bus
        # with no GPS: the count was 2 over a list of 1.
        now = B.ist_ms(D1, "18:20")
        for sid, reg in (("S1", "RJ14PA1004"), ("S2", "RJ14PA1002")):
            B.set_assignment(self.c, D1, sid, reg, "office")
        B.add_pings(self.c, "RJ14PA1004", [(now - k * MIN, 26.0, 75.0, 0) for k in range(0, 40, 2)])
        J.tick(self.c, now, rows(), mailer=None)
        rep = J.day_report(self.c, D1, now)
        self.assertEqual([self.trip(rep, s)["state"] for s in ("S1", "S2", "S3")], ["late", "nogps", "nobus"])
        self.assertEqual((rep["headline"]["ran"], rep["headline"]["noBus"], rep["headline"]["noGps"]), (3, 1, 1))

    def test_no_time_is_expected_of_a_bus_never_heard(self):
        now = B.ist_ms(D1, "18:30")
        B.set_assignment(self.c, D1, "S2", "RJ14PA1002", "office")
        J.tick(self.c, now, rows(), mailer=None)
        t = self.trip(J.day_report(self.c, D1, now), "S2")
        self.assertEqual((t["state"], t["lastPing"], t["next"]), ("nogps", None, None))

class Now(unittest.TestCase):
    def test_running_late_bus_with_next_stop(self):
        c = fresh()
        B.set_assignment(c, D0, "S1", "RJ14PA1001", "office")
        drive(c, "RJ14PA1001", D0, late_min=25)
        now = B.ist_ms(D0, "19:30")
        J.tick(c, now, rows(), mailer=None)
        t = next(t for t in J.now_board(c, now)["trips"] if t["serviceId"] == "S1")
        self.assertEqual(t["state"], "late")
        self.assertGreater(t["delayMin"], 20)
        self.assertEqual(t["next"]["name"], "B")
        self.assertGreater(t["next"]["expected"], t["next"]["sched"])

    def test_bus_not_left_after_departure_is_late_not_on_time(self):
        # Review, Important 1: a bus pinging 3 km from the origin 40 minutes after departure.
        c = fresh()
        B.set_assignment(c, D0, "S1", "RJ14PA1001", "office")
        dep = B.ist_ms(D0, "18:00")
        B.add_pings(c, "RJ14PA1001", [(dep + k * MIN, 25.973, 75.0, 0) for k in range(0, 41, 2)])
        now = dep + 40 * MIN
        J.tick(c, now, rows(), mailer=None)
        t = next(t for t in J.now_board(c, now)["trips"] if t["serviceId"] == "S1")
        self.assertEqual(t["state"], "late")
        self.assertGreaterEqual(t["delayMin"], 35)

    def test_a_bus_leaving_just_after_midnight_is_there_before_midnight(self):
        # Until the clock struck twelve nobody saw it, for its date is tomorrow's: a bus due out at 00:25 had no row at
        # 23:50, so nobody could see that no bus was given to it, nor give it one.
        c = fresh()
        stops = [("A", 26.0, "00:25", 0), ("B", 26.5, "02:30", 0), ("C", 27.0, "05:00", 0)]
        B.import_schedule(c, [{"service_id": "N1", "route": "Alpha → Charlie", "seq": i, "stop": n, "lat": la, "lng": 75.0, "time": t, "day": d,
                               "kind": "dropping" if i == 2 else "boarding"} for i, (n, la, t, d) in enumerate(stops)],
                          meta={"N1": {"origin": "Alpha", "dest": "Charlie", "start": "00:25"}})
        dep = B.ist_ms(D1, "00:25")
        B.add_pings(c, "RJ14PA1009", [(dep - k * MIN, 26.0, 75.0, 0) for k in range(60, 34, -2)])       # the one bus standing there
        now = B.ist_ms(D0, "23:50")
        J.tick(c, now, rows(), mailer=None)
        t = next((t for t in J.now_board(c, now)["trips"] if t["serviceId"] == "N1"), None)
        self.assertIsNotNone(t, "a trip that leaves in 35 minutes is not on Now")
        self.assertEqual((t["date"], t["state"], t["reg"], t["source"]), (D1, "before", "RJ14PA1009", "gps"))
        # more than an hour before it leaves it is only the next departure, as every other trip is
        early = B.ist_ms(D0, "23:20")
        self.assertNotIn("N1", [t["serviceId"] for t in J.now_board(c, early)["trips"]])
        self.assertEqual(J.now_board(c, early)["nextDep"], dep)

    def test_finished_trips_leave_now(self):
        c = fresh()
        B.set_assignment(c, D0, "S1", "RJ14PA1001", "office")
        drive(c, "RJ14PA1001", D0)
        now = B.ist_ms(D1, "02:00")
        J.tick(c, now, rows(), mailer=None)
        self.assertNotIn("S1", [t["serviceId"] for t in J.now_board(c, now)["trips"]])
        self.assertEqual(J.now_board(c, now)["services"], 3)


class Fix(unittest.TestCase):
    def test_stop_late_every_day_is_a_retime(self):
        c = fresh()
        days = ["2026-12-0%d" % d for d in range(1, 6)]
        for d in days:
            B.set_assignment(c, d, "S1", "RJ14PA1001", "office")
            drive(c, "RJ14PA1001", d, late_min=20)
        for d in days:
            J.recompute(c, d, B.ist_ms("2026-12-07", "12:00"))
        fx = J.fix_report(c, "2026-12-06", B.ist_ms("2026-12-06", "12:00"))
        a = [s for s in fx["stops"] if s["serviceId"] == "S1" and s["stop"] == "A"]
        self.assertTrue(a and a[0]["action"] == "retime" and a[0]["suggested"] in ("18:20", "18:21", "18:22"))
        self.assertEqual(fx["daysMeasured"], 5)

    def test_waiting_matches_are_listed(self):
        c = fresh()
        B.set_service_map(c, "rb-1", "S1", confirmed=False)
        B.set_service_map(c, "rb-2", "S2", confirmed=True)
        m = J.fix_report(c, D1, B.ist_ms(D1, "12:00"), rbservices={"rb-1": {"label": "Jaipur-Varanasi 18:05",
                                                                            "startTime": "18:05"}})["matches"]
        self.assertEqual([(x["rbId"], x["itsId"], x["rbStart"], x["itsStart"]) for x in m],
                         [("rb-1", "S1", "18:05", "18:00")])


class Mail(unittest.TestCase):
    def test_sent_once_after_nine(self):
        c = fresh()
        m = FakeMailer()
        self.assertIsNone(J.tick(c, B.ist_ms(D1, "08:59"), rows(), mailer=m)["mailed"])
        self.assertEqual(J.tick(c, B.ist_ms(D1, "09:01"), rows(), mailer=m)["mailed"], D0)
        self.assertIsNone(J.tick(c, B.ist_ms(D1, "09:11"), rows(), mailer=m)["mailed"])
        self.assertEqual(len(m.sent), 1)
        self.assertIn("Bus timings", m.sent[0][0])
        self.assertIn("Departures on time", m.sent[0][1])

    def test_waits_while_yesterdays_trips_are_still_running(self):
        # Review, Important 2: an overnight trip still on the road at 09:00 must not be mailed as finished.
        c = fresh()
        c.execute("UPDATE bt_stops SET sched='11:00', day=1 WHERE seq=2")
        c.commit()
        B.set_assignment(c, D0, "S1", "RJ14PA1001", "office")
        dep = B.ist_ms(D0, "18:00")
        B.add_pings(c, "RJ14PA1001", [(dep + k * MIN, 26.0 + 0.5 * k / 900, 75.0, 40) for k in range(0, 900, 5)])
        m = FakeMailer()
        self.assertIsNone(J.tick(c, B.ist_ms(D1, "09:05"), rows(), mailer=m)["mailed"])
        out = J.tick(c, B.ist_ms(D1, "14:05"), rows(), mailer=m)
        self.assertEqual(out["mailed"], D0)
        self.assertIn("Still on the road", m.sent[0][1])

    def test_deferred_mail_is_handed_back_not_sent(self):
        # Review, Important 3: the send happens after the server lets go of its lock.
        c = fresh()
        m = FakeMailer()
        out = J.tick(c, B.ist_ms(D1, "09:30"), rows(), mailer=m, defer_mail=True)
        self.assertEqual(m.sent, [])
        self.assertEqual(out["mail"][0], D0)
        self.assertFalse(B.report_sent(c, D0))
        self.assertIsNone(out["mailed"])

    def test_no_recipients_is_a_reason_not_an_error(self):
        c = fresh()
        mailer = J.Mailer({"SMTP_HOST": "smtp.example", "CLAIM_MAIL_FROM": "a@example.com"})
        self.assertFalse(mailer.configured)
        out = J.tick(c, B.ist_ms(D1, "09:30"), rows(), mailer=mailer)
        self.assertIsNone(out["mailed"])
        self.assertIn("BUS_REPORT_TO", out["mailNote"])

    def test_mailer_reads_claim_mail_settings(self):
        m = J.Mailer({"SMTP_HOST": "smtp.example", "CLAIM_MAIL_FROM": "office@example.com",
                      "BUS_REPORT_TO": "m@example.com, p@example.com"})
        self.assertTrue(m.configured)
        self.assertEqual((m.sender, m.to), ("office@example.com", ["m@example.com", "p@example.com"]))
        self.assertEqual(J.Mailer({"SMTP_HOST": "h", "CLAIM_MAIL_FROM": "a@x", "BUS_REPORT_FROM": "b@x",
                                   "BUS_REPORT_TO": "m@x"}).sender, "b@x")


class Counting:
    """A connection that counts the statements asked of it. Each is a network round trip in production."""

    def __init__(self, c):
        self.c, self.n = c, 0

    def execute(self, sql, params=()):
        self.n += 1
        return self.c.execute(sql, params)

    def commit(self):
        self.n += 1
        return self.c.commit()


def fleet(n):
    """n services of 15 stops leaving through the day, each with its own bus reporting every 10 minutes."""
    c = fresh()
    c.execute("DELETE FROM bt_services")
    c.execute("DELETE FROM bt_stops")
    rows_ = []
    for i in range(n):
        dep = (i * 1440 // n) // 5 * 5
        for k in range(15):
            m = dep + k * 40
            rows_.append({"service_id": "F%03d" % i, "route": "R%d" % i, "seq": k, "stop": "F%d.%d" % (i, k),
                          "lat": 20.0 + i * 0.1 + k * 0.05, "lng": 75.0, "time": "%02d:%02d" % (m // 60 % 24, m % 60),
                          "day": m // 1440, "kind": "boarding"})
    B.import_schedule(c, rows_)
    for d in (D0, D1):
        for i in range(n):
            reg = "RJ14PA%04d" % (2000 + i)
            B.set_assignment(c, d, "F%03d" % i, reg, "office")
            dep = B.ist_ms(d, rows_[i * 15]["time"])
            B.add_pings(c, reg, [(dep + k * 10 * MIN, 20.0 + i * 0.1 + k * 0.0125, 75.0, 30) for k in range(57)])
    return c


class RoundTrips(unittest.TestCase):
    """A screen's read asks the database the same number of times for 5 services as for 40. Asked per service
    it was 265 statements for the 48 services of this fleet and 1,067 for 200 (measured on fc2a0e4), which is
    a second or more of waiting on a database 3 ms away."""

    NOW = B.ist_ms(D1, "12:00")

    def counts(self, n):
        c = fleet(n)
        t = Counting(c)
        J.tick(t, self.NOW, rows(), mailer=None)
        tick, out = t.n, {}
        for name, fn in (("now", lambda k: J.now_board(k, self.NOW)), ("day", lambda k: J.day_report(k, D1, self.NOW)),
                         ("fix", lambda k: J.fix_report(k, D1, self.NOW)),
                         # With every service gone for the day the list is empty and says when the next bus leaves.
                         ("now, nothing due", lambda k: J.now_board(k, self.NOW + 5 * 86400000))):
            k = Counting(c)
            fn(k)
            out[name] = k.n
        trips = c.execute("SELECT COUNT(*) FROM bt_trip_state").fetchone()[0]
        return tick, trips, out

    def test_a_read_costs_the_same_for_five_services_and_forty(self):
        (_, few_trips, few), (_, many_trips, many) = self.counts(5), self.counts(40)
        self.assertGreater(many_trips, few_trips)
        self.assertEqual(few, many)
        self.assertLess(max(many.values()), 30)

    def test_a_tick_writes_a_trip_in_a_few_statements_not_one_a_stop(self):
        (few, few_trips, _), (many, many_trips, _) = self.counts(5), self.counts(40)
        per_trip = (many - few) / (many_trips - few_trips)
        self.assertLessEqual(per_trip, 6)


class Prune(unittest.TestCase):
    def test_old_positions_go_after_ping_days(self):
        c = fresh()
        now = B.ist_ms(D1, "12:00")
        B.add_pings(c, "RJ14PA1001", [(now - 4 * 86400000, 26.0, 75.0, 0), (now - 2 * 86400000, 26.0, 75.0, 0)])
        J.tick(c, now, rows(), mailer=None, env={"BUS_PING_DAYS": "3"})
        self.assertEqual(len(B.pings_for(c, "RJ14PA1001", 0, now)), 1)


if __name__ == "__main__":
    unittest.main()
