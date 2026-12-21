#!/usr/bin/env python3
"""bustime_assign: which bus runs each ITS service on a day.

The office's word wins, then the gate check (the driver picked the service at the bus), then redBus's
assignment, then a GPS guess: exactly one bus standing within 300 m of the origin in the hour before
departure. Gate checks and redBus speak redBus's service ids, so they count only through a CONFIRMED
redBus-to-ITS match.

    python3 test_bustime_assign.py
"""
import os, sys, tempfile, unittest

os.environ["DB_PATH"] = tempfile.mktemp(suffix=".db")
for k in ("DATABASE_URL", "TURSO_URL", "TURSO_DATABASE_URL", "ENABLE_DEMO_SEED"):
    os.environ.pop(k, None)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import sync_server as S  # noqa: E402
import bustime_store as B  # noqa: E402
import bustime_assign as A  # noqa: E402

DATE = "2026-12-21"
ORIGIN = (26.9230, 75.7990)
MIN = 60000


def fresh():
    c = S.db()
    for t in ("bt_services", "bt_stops", "bt_assignments", "bt_pings", "bt_service_map"):
        c.execute("DELETE FROM " + t)
    c.commit()
    B.import_schedule(c, [
        {"service_id": "125484", "route": "Jaipur → Varanasi", "seq": 0, "stop": "Jaipur: Polovictory",
         "lat": ORIGIN[0], "lng": ORIGIN[1], "time": "18:00", "day": 0},
        {"service_id": "125484", "route": "Jaipur → Varanasi", "seq": 1, "stop": "Varanasi: Chandpur",
         "lat": 25.3176, "lng": 82.9739, "time": "11:01", "day": 1}],
        meta={"125484": {"origin": "Jaipur", "dest": "Varanasi", "start": "18:00"}})
    return c


DEP = B.ist_ms(DATE, "18:00")


def gate(reg, rb="rb-77", at=None):
    return {"g1": {"id": "g1", "serviceId": rb, "regNo": reg, "startedAt": at or DEP - 30 * MIN, "date": DATE}}


def rbassign(reg, rb="rb-77"):
    return {"as-%s-%s" % (rb, DATE): {"serviceId": rb, "date": DATE, "obs": [{"vehicleNo": reg, "at": DEP - 5 * 3600000}]}}


def rows(gatechecks=None, assign=None):
    return {"gatechecks": gatechecks or {}, "rbassign": assign or {}, "rbservices": {}}


class Resolve(unittest.TestCase):
    def test_office_beats_gate_beats_redbus_beats_gps(self):
        c = fresh()
        B.set_service_map(c, "rb-77", "125484", confirmed=True)
        B.add_pings(c, "RJ14PA4444", [(DEP - 20 * MIN, ORIGIN[0], ORIGIN[1], 0)])
        now = DEP + 10 * MIN
        self.assertEqual(A.resolve(c, DATE, now, rows())["125484"], ("RJ14PA4444", "gps"))
        self.assertEqual(A.resolve(c, DATE, now, rows(assign=rbassign("RJ14PA3333")))["125484"], ("RJ14PA3333", "redbus"))
        self.assertEqual(A.resolve(c, DATE, now, rows(gate("RJ14PA2222"), rbassign("RJ14PA3333")))["125484"],
                         ("RJ14PA2222", "gate"))
        B.set_assignment(c, DATE, "125484", "RJ14PA1111", "office")
        self.assertEqual(A.resolve(c, DATE, now, rows(gate("RJ14PA2222"), rbassign("RJ14PA3333")))["125484"],
                         ("RJ14PA1111", "office"))

    def test_resolved_bus_is_stored_but_never_over_the_office(self):
        c = fresh()
        B.set_service_map(c, "rb-77", "125484", confirmed=True)
        A.resolve(c, DATE, DEP, rows(gate("RJ14PA2222")))
        self.assertEqual(B.assignments(c, DATE)["125484"], ("RJ14PA2222", "gate"))
        B.set_assignment(c, DATE, "125484", "", "office")          # the office says: no bus ran
        self.assertEqual(A.resolve(c, DATE, DEP, rows(gate("RJ14PA2222")))["125484"], ("", "office"))

    def test_an_earlier_answer_stays_when_its_evidence_is_gone(self):
        c = fresh()
        B.add_pings(c, "RJ14PA4444", [(DEP - 20 * MIN, ORIGIN[0], ORIGIN[1], 0)])
        A.resolve(c, DATE, DEP, rows())
        B.prune_pings(c, DEP + 1)
        self.assertEqual(A.resolve(c, DATE, DEP + 600 * MIN, rows())["125484"], ("RJ14PA4444", "gps"))

    def test_unconfirmed_match_is_ignored(self):
        c = fresh()
        B.set_service_map(c, "rb-77", "125484", confirmed=False)
        self.assertNotIn("125484", A.resolve(c, DATE, DEP, rows(gate("RJ14PA2222"), rbassign("RJ14PA3333"))))

    def test_gate_check_from_another_day_is_ignored(self):
        c = fresh()
        B.set_service_map(c, "rb-77", "125484", confirmed=True)
        old = gate("RJ14PA2222", at=DEP - 30 * 3600000)
        self.assertNotIn("125484", A.resolve(c, DATE, DEP, rows(old)))

    def test_two_buses_at_the_origin_is_no_guess(self):
        c = fresh()
        B.add_pings(c, "RJ14PA4444", [(DEP - 20 * MIN, ORIGIN[0], ORIGIN[1], 0)])
        B.add_pings(c, "RJ14PA5555", [(DEP - 10 * MIN, ORIGIN[0] + 0.001, ORIGIN[1], 0)])
        self.assertNotIn("125484", A.resolve(c, DATE, DEP + 5 * MIN, rows()))

    def test_a_bus_already_on_another_service_is_not_guessed(self):
        c = fresh()
        B.import_schedule(c, [{"service_id": "125572", "route": "Jaipur → Varanasi", "seq": 0, "stop": "Jaipur: Polovictory",
                               "lat": ORIGIN[0], "lng": ORIGIN[1], "time": "18:00", "day": 0},
                              {"service_id": "125572", "route": "Jaipur → Varanasi", "seq": 1, "stop": "Varanasi",
                               "lat": 25.3, "lng": 82.9, "time": "11:00", "day": 1}])
        B.set_assignment(c, DATE, "125572", "RJ14PA4444", "office")
        B.add_pings(c, "RJ14PA4444", [(DEP - 20 * MIN, ORIGIN[0], ORIGIN[1], 0)])
        self.assertNotIn("125484", A.resolve(c, DATE, DEP + 5 * MIN, rows()))

    def test_a_bus_driving_past_is_not_standing_at_the_origin(self):
        c = fresh()
        B.add_pings(c, "RJ14PA4444", [(DEP - 20 * MIN, ORIGIN[0], ORIGIN[1], 45)])
        self.assertNotIn("125484", A.resolve(c, DATE, DEP + 5 * MIN, rows()))

    def test_bus_400m_away_is_not_at_the_origin(self):
        c = fresh()
        B.add_pings(c, "RJ14PA4444", [(DEP - 20 * MIN, ORIGIN[0] + 0.0036, ORIGIN[1], 0)])   # ~400 m north
        self.assertNotIn("125484", A.resolve(c, DATE, DEP + 5 * MIN, rows()))

    def test_no_guess_before_the_hour_before_departure(self):
        c = fresh()
        B.add_pings(c, "RJ14PA4444", [(DEP - 90 * MIN, ORIGIN[0], ORIGIN[1], 0)])
        self.assertNotIn("125484", A.resolve(c, DATE, DEP - 70 * MIN, rows()))

    def test_one_bus_written_three_ways(self):
        c = fresh()
        B.set_service_map(c, "rb-77", "125484", confirmed=True)
        got = A.resolve(c, DATE, DEP, rows(gate("RJ 14 PA 1023")))["125484"]
        self.assertEqual(got, (S.norm_reg("RJ14PA1023"), "gate"))
        B.add_pings(c, "rj-14-pa-1023", [(DEP + 5 * MIN, 26.0, 75.0, 40)])
        self.assertEqual(len(B.pings_for(c, got[0], DEP, DEP + 10 * MIN)), 1)


class Suggest(unittest.TestCase):
    META = [{"service_id": "125484", "origin": "Jaipur", "dest": "Varanasi", "start": "18:00"},
            {"service_id": "125572", "origin": "Jaipur", "dest": "Varanasi", "start": "20:00"}]

    def test_one_candidate_is_suggested(self):
        rb = {"rb-1": {"origin": "JAIPUR", "dest": "Varanasi ", "startTime": "06:10 PM"},
              "rb-2": {"origin": "Jaipur", "dest": "Varanasi", "startTime": "19:55"}}
        self.assertEqual(sorted(A.suggest_service_map(rb, self.META)), [("rb-1", "125484"), ("rb-2", "125572")])

    def test_two_candidates_is_no_suggestion(self):
        meta = self.META + [{"service_id": "125999", "origin": "Jaipur", "dest": "Varanasi", "start": "18:10"}]
        self.assertEqual(A.suggest_service_map({"rb-1": {"origin": "Jaipur", "dest": "Varanasi", "startTime": "18:05"}},
                                               meta), [])

    def test_no_time_or_other_route_is_no_suggestion(self):
        rb = {"rb-1": {"origin": "Jaipur", "dest": "Varanasi"},
              "rb-2": {"origin": "Jaipur", "dest": "Lucknow", "startTime": "18:00"}}
        self.assertEqual(A.suggest_service_map(rb, self.META), [])

    def test_store_suggestions_keeps_confirmed_and_rejected(self):
        c = fresh()
        B.set_service_map(c, "rb-1", "125484", confirmed=True)
        n = A.store_suggestions(c, {"rb-1": {"origin": "Jaipur", "dest": "Varanasi", "startTime": "20:00"},
                                    "rb-2": {"origin": "Jaipur", "dest": "Varanasi", "startTime": "18:00"}})
        self.assertEqual(n, 1)
        self.assertEqual(B.service_map(c), {"rb-1": ("125484", True), "rb-2": ("125484", False)})


if __name__ == "__main__":
    unittest.main()
