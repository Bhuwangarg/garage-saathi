#!/usr/bin/env python3
"""bustime_engine: when a bus left and reached each stop, from its GPS track (ported from gps_tracker).

    python3 test_bustime_engine.py
"""
import random
import unittest

from bustime_engine import Ping, Settings, Stop, evaluate_trip, haversine_m, segment_hit
MIN = 60_000
T0 = 1_800_000_000_000            # an arbitrary epoch-ms base

# Three stops on a straight north-south line, about 11 km apart.
A = (26.000, 75.000)
B = (26.100, 75.000)
C = (26.200, 75.000)


def stops():
    return [Stop(0, "A", *A, T0), Stop(1, "B", *B, T0 + 20 * MIN), Stop(2, "C", *C, T0 + 40 * MIN)]


def drive(start_ms, lat0, lat1, minutes, step_min=1):
    """Pings every step_min minutes from lat0 to lat1 along lng 75.0."""
    out = []
    for k in range(0, minutes + 1, step_min):
        f = k / minutes
        out.append(Ping(start_ms + k * MIN, lat0 + (lat1 - lat0) * f, 75.0, 40))
    return out


def park(start_ms, lat, minutes):
    return [Ping(start_ms + k * MIN, lat, 75.0, 0) for k in range(minutes + 1)]


class Geo(unittest.TestCase):
    def test_haversine_one_hundredth_degree(self):
        self.assertAlmostEqual(haversine_m(26.0, 75.0, 26.01, 75.0), 1112, delta=3)

    def test_segment_passes_through_circle(self):
        hit = segment_hit((25.99, 75.0), (26.01, 75.0), A, 300)
        self.assertIsNotNone(hit)
        t_in, t_out = hit
        self.assertAlmostEqual(t_in, 0.5 - 300 / 2224, places=2)
        self.assertAlmostEqual(t_out, 0.5 + 300 / 2224, places=2)

    def test_segment_misses_circle(self):
        self.assertIsNone(segment_hit((25.99, 75.01), (26.01, 75.01), A, 300))


class Engine(unittest.TestCase):
    def test_exactly_on_time_trip(self):
        pings = park(T0 - 10 * MIN, A[0], 10)[:-1] + drive(T0, A[0], B[0], 20) + drive(T0 + 20 * MIN, B[0], C[0], 20)[1:]
        r = evaluate_trip(stops(), pings, T0 + 60 * MIN)
        self.assertEqual([x.status for x in r.stops], ["on_time", "on_time", "on_time"])
        # Leaves A's 300 m circle ~33 s after T0; enters B's ~33 s before its time.
        self.assertLess(abs(r.stops[0].delay_min), 1)
        self.assertLess(abs(r.stops[1].delay_min), 1)
        self.assertTrue(r.finished)

    def test_late_departure_carries_to_later_stops(self):
        late = 12 * MIN
        pings = park(T0 - 10 * MIN, A[0], 22) + drive(T0 + late, A[0], C[0], 40)[1:]
        r = evaluate_trip(stops(), pings, T0 + 70 * MIN)
        self.assertEqual(r.stops[0].status, "late")
        self.assertAlmostEqual(r.stops[0].delay_min, 12.5, delta=0.6)
        self.assertEqual(r.stops[2].status, "late")

    def test_leaving_boarding_point_early_is_flagged(self):
        pings = drive(T0, A[0], C[0], 30)            # 10 minutes ahead at B and C
        r = evaluate_trip(stops(), pings, T0 + 60 * MIN)
        self.assertEqual(r.stops[1].status, "early")
        self.assertTrue(r.stops[1].left_early)
        self.assertEqual(r.stops[2].status, "on_time")  # arriving early at the last stop is fine

    def test_sparse_pings_still_catch_a_drive_through(self):
        # One ping every 5 minutes at ~33 km/h: ~2.8 km apart, so no ping lands in B's circle.
        pings = drive(T0, A[0], C[0], 40, step_min=5)
        pings = [p for p in pings if haversine_m(p.lat, p.lng, *B) > 300]
        r = evaluate_trip(stops(), pings, T0 + 60 * MIN)
        self.assertIsNotNone(r.stops[1].arrived_ms)
        self.assertLess(abs(r.stops[1].delay_min), 1.5)

    def test_skipped_stop_is_missed(self):
        # Goes A -> C on a road 2 km east of B.
        pings = drive(T0, A[0], A[0] + 0.05, 10)
        pings += [Ping(T0 + (10 + k) * MIN, 26.05 + 0.005 * k, 75.02, 40) for k in range(1, 11)]
        pings += drive(T0 + 25 * MIN, 26.15, C[0], 15)
        r = evaluate_trip(stops(), pings, T0 + 60 * MIN)
        self.assertEqual(r.stops[1].status, "missed")
        self.assertIsNotNone(r.stops[2].arrived_ms)

    def test_projection_for_a_running_late_bus(self):
        pings = park(T0 - 5 * MIN, A[0], 20) + drive(T0 + 15 * MIN, A[0], B[0], 20)[1:6]
        now = T0 + 20 * MIN
        r = evaluate_trip(stops(), pings, now)
        self.assertEqual(r.next_seq, 1)
        self.assertGreaterEqual(r.stops[1].projected_delay_min, 15)
        self.assertGreaterEqual(r.stops[2].projected_delay_min, 15)
        self.assertFalse(r.finished)

    def test_silent_gps(self):
        r = evaluate_trip(stops(), [], T0 + 10 * MIN)
        self.assertTrue(r.stale)
        self.assertIn("no GPS", r.notes[0])

    def test_far_future_stop_is_not_matched_early(self):
        # A return trip passes the destination three hours before it is due: must not count.
        s = stops()
        s[2].sched_ms = T0 + 5 * 60 * MIN
        pings = drive(T0, A[0], C[0], 40)
        r = evaluate_trip(s, pings, T0 + 60 * MIN)
        self.assertIsNone(r.stops[2].arrived_ms)

    def test_settings_on_time_window(self):
        pings = park(T0 - 10 * MIN, A[0], 17) + drive(T0 + 7 * MIN, A[0], C[0], 40)[1:]
        loose = evaluate_trip(stops(), pings, T0 + 70 * MIN, Settings(on_time_min=15))
        strict = evaluate_trip(stops(), pings, T0 + 70 * MIN, Settings(on_time_min=5))
        self.assertEqual(loose.stops[0].status, "on_time")
        self.assertEqual(strict.stops[0].status, "late")


class Ported(unittest.TestCase):
    def test_unsorted_pings_same_result(self):
        pings = park(T0 - 10 * MIN, A[0], 10)[:-1] + drive(T0, A[0], C[0], 40)
        shuffled = pings[:]
        random.Random(7).shuffle(shuffled)
        a = evaluate_trip(stops(), pings, T0 + 60 * MIN)
        b = evaluate_trip(stops(), shuffled, T0 + 60 * MIN)
        self.assertEqual([(x.arrived_ms, x.departed_ms, x.status) for x in a.stops],
                         [(x.arrived_ms, x.departed_ms, x.status) for x in b.stops])

    def test_past_midnight_stop(self):
        # A stop due 21 h after departure (next day) is matched by a ping on that next day.
        s = [Stop(0, "A", *A, T0), Stop(1, "C", *C, T0 + 21 * 60 * MIN)]
        pings = park(T0 - 2 * MIN, A[0], 4) + drive(T0 + 20 * 60 * MIN + 40 * MIN, A[0] + 0.01, C[0], 20)
        r = evaluate_trip(s, pings, T0 + 22 * 60 * MIN)
        self.assertIsNotNone(r.stops[1].arrived_ms)
        self.assertEqual(r.stops[1].status, "on_time")


if __name__ == "__main__":
    unittest.main()
