#!/usr/bin/env python3
"""Timetable import for bus timing (ported from gps_tracker tests/test_site_pickups.py and the ITS
parts of tests/test_its_departures_daily.py), plus loading into Garage Saathi's bt_ tables.
Every phone-like number in these fixtures is made up.

    python3 test_bustime_import.py
"""
import io
import json
import os
import sys
import tempfile
import unittest
import urllib.error

os.environ["DB_PATH"] = tempfile.mktemp(suffix=".db")
for k in ("DATABASE_URL", "TURSO_URL", "TURSO_DATABASE_URL", "ENABLE_DEMO_SEED"):
    os.environ.pop(k, None)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import bustime_b2c as b2c  # noqa: E402
import bustime_its as its  # noqa: E402
import bustime_pickups as pickups  # noqa: E402
import bustime_import as store  # noqa: E402  (the tracker's store._check_order now lives here)


# ITS's own sample (API Own B2C document, 19 Oct 2026): demo company, Ahmedabad -> Rajkot search.
SAMPLE_ROW = {
    "FromCityId": 1, "FromCityName": "Ahmedabad", "ToCityId": 70, "ToCityName": "Rajkot",
    "RouteID": 52605, "RouteTimeID": 110116, "RouteName": "Nalsarovar To Rajkot 2 X 1 A/C (36) SLP ",
    "RouteTime": "02:30 AM", "CityTime": "03:30 AM", "ArrivalTime": "04:30 AM",
    "BoardingPoints": "3309|Divyabhaskar S.G Highway|03:42 AM|9000000002#830|Ahmedabad|03:50 AM|#6|Abc Tempal, Abd|03:51 AM|919000000003",
    "DroppingPoints": "32|Limda Chowk,Rajkot-1|06:00 AM#33|Motitanki Chowk|06:10 AM",
    "ReferenceNumber": "1#1#70#52605#110116#384#18102026#02:30 AM#03:30 AM#2",
}



class Parsing(unittest.TestCase):
    def test_minutes_of_day(self):
        self.assertEqual(its.minutes_of_day("03:42 AM"), 222)
        self.assertEqual(its.minutes_of_day("12:05 AM"), 5)
        self.assertEqual(its.minutes_of_day("12:30 PM"), 750)
        self.assertEqual(its.minutes_of_day("11:59 pm"), 1439)
        self.assertEqual(its.minutes_of_day("15:05"), 905)
        self.assertIsNone(its.minutes_of_day("13:00 PM"))
        self.assertIsNone(its.minutes_of_day(""))

    def test_parse_points_with_and_without_phone(self):
        b = its.parse_points(SAMPLE_ROW["BoardingPoints"], "boarding")
        self.assertEqual([p["id"] for p in b], ["3309", "830", "6"])
        self.assertEqual(b[1], {"id": "830", "name": "Ahmedabad", "minute": 230, "kind": "boarding"})
        d = its.parse_points(SAMPLE_ROW["DroppingPoints"], "dropping")
        self.assertEqual([(p["name"], p["minute"]) for p in d], [("Limda Chowk,Rajkot-1", 360), ("Motitanki Chowk", 370)])
        self.assertEqual(its.parse_points("", "boarding"), [])
        self.assertEqual(its.parse_points("7|No time||", "boarding"), [])

    def test_parse_coords_tolerates_field_names_and_blanks(self):
        rows = [{"PickupID": 3309, "Latitude": "23.0350", "Longitude": "72.5070"},
                {"PM_PickupID": "830", "PM_Lat": 0, "PM_Long": 0},           # blank, sent as zeros
                {"BoardingPointId": "6", "lat": "", "lng": ""},
                {"id": "9", "lat": 51.5, "lng": -0.1}]                       # not in India
        self.assertEqual(its.parse_coords(rows), {"3309": (23.035, 72.507)})


class OfficialDocument(unittest.TestCase):
    """The examples in ITS's own "API Own B2C" document (23 Oct 2026 version)."""

    def test_boarding_point_details(self):
        data = {"itsBoardingPoint": [
            {"PickUpID": 3313, "PickUpName": "Indira Circle", "PickUpTime": "03:19 PM",
             "Latitude": "22.28854", "Longitude": "70.771323", "PickupAddress": "University Road",
             "PickupNameWithTime": "Indira Circle - 03:19 PM"},
            {"PickUpID": 3312, "PickUpName": "Big Bazaar", "PickUpTime": "03:29 PM",
             "Latitude": "", "Longitude": "", "PickupAddress": "", "PickupNameWithTime": ""}]}
        self.assertEqual(its.parse_coords(its._rows(data, None)), {"3313": (22.28854, 70.771323)})

    def test_available_routes(self):
        row = {"RouteTimeID": 110116, "RouteTime": "02:30 AM", "FromCityName": "Ahmedabad", "ToCityName": "Rajkot",
               "BoardingPoints": "3309|Divyabhaskar|03:42 AM|9000000002#830|Ahmedabad|03:50 AM|"
                                 "#6|Abc Tempal, Abd|03:51 AM|919000000003#3755|Setellight (Pickup Van)|04:30 AM|9000000004",
               "DroppingPoints": "32|Limda Chowk|06:00 AM#33|Motitanki Chowk|06:10 AM"}
        pts, start = its.service_points({"start_minute": its.minutes_of_day(row["RouteTime"]), "rows": [row], "coords": {}})
        self.assertEqual(start, 150)
        self.assertEqual([p["id"] for p in pts], ["3309", "830", "6", "3755", "32", "33"])


class Building(unittest.TestCase):
    def services(self, coords=None):
        night = dict(SAMPLE_ROW, FromCityId=70, ToCityId=99, BoardingPoints="32|Limda Chowk,Rajkot-1|06:05 AM|",
                     DroppingPoints="77|Far Town|01:10 AM")          # after midnight: next day
        return {"110116": {"route_name": "Nalsarovar To Rajkot", "start_minute": 150,
                           "rows": [SAMPLE_ROW, night], "coords": coords or {}, "boarding_refs": {}}}

    def test_points_in_running_order_across_midnight(self):
        pts, start = its.service_points(self.services()["110116"])
        self.assertEqual(start, 150)
        self.assertEqual([p["id"] for p in pts], ["3309", "830", "6", "32", "33", "77"])
        self.assertEqual(pts[3]["kind"], "both")        # dropping point in one search, boarding in another
        self.assertEqual(pts[3]["minute"], 360)         # keeps the earlier time
        self.assertEqual(pts[-1]["after_start"], 1440 - 150 + 70)

    def test_schedule_rows_keep_only_stops_with_coordinates(self):
        svc = self.services({"3309": (23.03, 72.50), "830": (23.02, 72.57)})
        ov = {"33": {"skip": False, "coords": (22.30, 70.80)}, "6": {"skip": True, "coords": None},
              "77": {"skip": False, "coords": (22.0, 70.0)}}
        rows, check = its.schedule_rows(svc, ov)
        self.assertEqual([r["point_id"] for r in rows], ["3309", "830", "33", "77"])
        self.assertEqual([r["seq"] for r in rows], [0, 1, 2, 3])
        self.assertEqual((rows[-1]["time"], rows[-1]["day"]), ("01:10", 1))
        self.assertEqual(rows[2]["kind"], "dropping")
        store._check_order(rows)                         # loads without a day-column complaint
        cov = its.coverage(check)
        self.assertEqual(cov["boarding"], {"points": 4, "from_its": 2, "from_override": 0, "from_pickup_master": 0, "missing": 1, "skipped": 1})
        self.assertEqual(cov["dropping"], {"points": 2, "from_its": 0, "from_override": 2, "from_pickup_master": 0, "missing": 0, "skipped": 0})

    def test_overrides_file(self):
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, "o.csv")
            with open(p, "w", encoding="utf-8") as f:
                f.write("point_id,name,lat,lng,skip\n33,Motitanki,22.30,70.80,\n6,,,,1\n")
            self.assertEqual(its.read_overrides(p), {"33": {"skip": False, "coords": (22.30, 70.80)},
                                                     "6": {"skip": True, "coords": None}})
            with open(p, "w", encoding="utf-8") as f:
                f.write("point_id,lat,lng\n33,0,0\n")
            with self.assertRaisesRegex(ValueError, "line 2"):
                its.read_overrides(p)


class FakeResp(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


class FakeOpener:
    """Answers by path; records what was asked."""

    def __init__(self, answers):
        self.answers, self.seen = answers, []

    def open(self, req, timeout=None):
        path = req.full_url.split("://", 1)[1].split("/", 1)[1].split("?")[0]
        self.seen.append(("/" + path, dict(req.header_items())))
        a = self.answers["/" + path]
        a = a.pop(0) if isinstance(a, list) else a
        if isinstance(a, int):
            raise urllib.error.HTTPError(req.full_url, a, "x", {}, None)
        return FakeResp(json.dumps(a).encode())


class ClientTest(unittest.TestCase):
    def client(self, answers, base="https://relay.example", relay_key="rk-secret"):
        op = FakeOpener(answers)
        return its.Client("verify-secret", base=base, relay_key=relay_key, opener=op, sleep=lambda s: None), op

    def test_token_then_routes(self):
        c, op = self.client({"/GenerateAccessToken": {"status": 1, "data": {"token": "tok1", "expiration": ""}},
                             "/api/Route/GetAvailableRoutes_STax": {"status": 1, "data": {"allRouteBusLists": [SAMPLE_ROW]}}})
        self.assertEqual(c.routes(1, 70, "2026-12-12")[0]["RouteTimeID"], 110116)
        tok_hdrs = op.seen[0][1]
        self.assertEqual(tok_hdrs.get("Verifycall"), "verify-secret")
        self.assertEqual(tok_hdrs.get("X-relay-key"), "rk-secret")
        self.assertEqual(op.seen[1][1].get("Authorization"), "Bearer tok1")

    def test_relay_key_never_sent_to_its(self):
        c, op = self.client({"/GenerateAccessToken": {"status": 1, "data": "tok"},
                             "/api/Route/GetSources": {"status": 1, "data": {"itsSources": []}}},
                            base="https://apiownb2cres.itspl.net")
        c.sources()
        self.assertTrue(all("X-relay-key" not in h for _, h in op.seen))

    def test_refused_token_gets_one_fresh_one(self):
        c, op = self.client({"/GenerateAccessToken": [{"status": 1, "data": "t1"}, {"status": 1, "data": "t2"}],
                             "/api/Route/GetBoardingPointDetails": [{"status": 0, "message": "Unauthorized Access"},
                                                                    {"status": 1, "data": [{"PickupID": 1}]}]})
        self.assertEqual(c.boarding_details("ref"), [{"PickupID": 1}])
        self.assertEqual([p for p, _ in op.seen].count("/GenerateAccessToken"), 2)

    def test_no_data_is_empty_and_errors_hide_secrets(self):
        c, _ = self.client({"/GenerateAccessToken": {"status": 1, "data": "tok"},
                            "/api/Route/GetDestinationsBasedOnSource": {"status": 0, "message": "No data found!"},
                            "/api/Route/GetSources": 500})
        self.assertEqual(c.destinations(5), [])
        with self.assertRaises(its.ItsError) as e:
            c.sources()
        self.assertNotIn("secret", str(e.exception))

    def test_only_read_paths(self):
        c, op = self.client({})
        with self.assertRaisesRegex(its.ItsError, "not a read-only"):
            c.post("/api/Booking/BookSeat")
        self.assertEqual(op.seen, [])

    def test_collect_merges_pairs_and_reads_coordinates(self):
        drop = dict(SAMPLE_ROW, FromCityId=70, ToCityId=99, BoardingPoints="32|Limda Chowk,Rajkot-1|06:05 AM|",
                    DroppingPoints="77|Far Town|01:10 AM", ReferenceNumber="ref-rajkot")
        c, op = self.client({
            "/GenerateAccessToken": {"status": 1, "data": "tok"},
            "/api/Route/GetSources": {"status": 1, "data": {"itsSources": [{"CM_CityID": 1}, {"CM_CityID": 70}]}},
            "/api/Route/GetDestinationsBasedOnSource": [{"status": 1, "data": {"itsDestinations": [{"CM_CityID": 70}]}},
                                                        {"status": 1, "data": {"itsDestinations": [{"CM_CityID": 99}]}}],
            "/api/Route/GetAvailableRoutes_STax": [{"status": 1, "data": {"allRouteBusLists": [SAMPLE_ROW]}},
                                                   {"status": 1, "data": {"allRouteBusLists": [drop]}}],
            "/api/Route/GetBoardingPointDetails": [{"status": 1, "data": [{"PickupID": 3309, "Latitude": 23.03, "Longitude": 72.5}]},
                                                   {"status": 1, "data": [{"PickupID": 32, "Latitude": 22.29, "Longitude": 70.79}]}],
        })
        svcs = its.collect(c, "2026-12-12", log=lambda m: None)
        self.assertEqual(list(svcs), ["110116"])
        self.assertEqual(len(svcs["110116"]["rows"]), 2)
        self.assertEqual(svcs["110116"]["coords"], {"3309": (23.03, 72.5), "32": (22.29, 70.79)})



def row(rtid, frm, fid, to, tid, cities, board, drop, start="06:00 PM"):
    return {"RouteTimeID": rtid, "RouteName": f"R{rtid}", "RouteTime": start, "FromCityName": frm, "FromCityId": fid,
            "ToCityName": to, "ToCityId": tid, "RTPD_CityList": cities, "BoardingPoints": board,
            "DroppingPoints": drop, "ReferenceNumber": f"ref-{rtid}-{fid}-{tid}"}


class FakeSite:
    """One service J(1) -> A(2) -> V(3); the site sells every forward pair."""
    CITIES = [(1, "Jaipur", 2, "Agra"), (1, "Jaipur", 3, "Varanasi"), (2, "Agra", 3, "Varanasi")]
    BOARD = {1: "10|Jaipur Stand|06:00 PM|9000000001", 2: "20|Agra Stop|11:30 PM|"}
    DROP = {2: "20|Agra Stop|11:30 PM", 3: "30|Varanasi Circle|11:00 AM"}

    def __init__(self):
        self.searched = []
        self.calls = 0

    def cities(self):
        return self.CITIES

    def routes(self, f, t, d):
        self.searched.append((f, t))
        names = {1: "Jaipur", 2: "Agra", 3: "Varanasi"}
        return [row(500, names[f], f, names[t], t, "Jaipur-Agra-Varanasi", self.BOARD[f], self.DROP[t])]


class Site(unittest.TestCase):
    def test_city_list_with_and_without_times(self):
        self.assertEqual(b2c.city_list({"RTPD_CityList": "Jaipur-Dausa-Mehandipur Balaji-Varanasi"}),
                         ["Jaipur", "Dausa", "Mehandipur Balaji", "Varanasi"])
        self.assertEqual(b2c.city_list({"RTPD_CityList": "Nalsarovar (2:30 AM)-Ahmedabad (3:30 AM)-Rajkot (4:30 AM)"}),
                         ["Nalsarovar", "Ahmedabad", "Rajkot"])

    def test_scrub_removes_phone_numbers(self):
        self.assertEqual(b2c.scrub("10|Stand|06:00 PM|9000000001#11|X 01400000000|07:00 PM|"),
                         "10|Stand|06:00 PM|#11|X |07:00 PM|")

    def test_discover_skips_explained_pairs_then_fills_every_city(self):
        site = FakeSite()
        svcs = b2c.discover(site, "2026-12-12", log=lambda m: None)
        self.assertEqual(list(svcs), ["500"])
        self.assertEqual(site.searched[0], (1, 2))
        self.assertEqual(sorted(set(site.searched)), [(1, 2), (1, 3), (2, 3)])
        pts, _ = its.service_points(svcs["500"])
        self.assertEqual([(p["id"], p["kind"], p["city"]) for p in pts],
                         [("10", "boarding", "Jaipur"), ("20", "both", "Agra"), ("30", "dropping", "Varanasi")])


class FlakySite(FakeSite):
    def __init__(self):
        super().__init__()
        self.fail_once = {(2, 3)}
        self.sleep = lambda s: None

    def routes(self, f, t, d):
        if (f, t) in self.fail_once:
            self.fail_once.discard((f, t))
            raise b2c.SiteError("network: getaddrinfo failed")
        return super().routes(f, t, d)


class Retry(unittest.TestCase):
    def test_failed_pairs_are_searched_again_at_the_end(self):
        svcs = b2c.discover(FlakySite(), "2026-12-12", log=lambda m: None)
        pts, _ = its.service_points(svcs["500"])
        self.assertEqual(pts[1]["kind"], "both")          # Agra's boarding point came from the retried 2->3


class Pickups(unittest.TestCase):
    def pm(self):
        rows = [{"city": "Lucknow", "name": n, "lat": la, "lng": lo} for n, la, lo in
                [("Shaheed path police point", 26.7769, 80.8825), ("Charbagh", 26.83, 80.92),
                 ("Polytechnic", 26.87, 80.99), ("Awadh Choraha", 26.9355, 75.7314)]]
        rows.append({"city": "Agra", "name": "Imperial Hotel", "lat": 0.0, "lng": 0.0})
        return pickups.PickupMaster(rows)

    def test_lookup_matches_name_and_rejects_far_and_blank(self):
        pm = self.pm()
        self.assertEqual(pm.lookup("Lucknow", "Shaheed path police point 9000000001"), (26.7769, 80.8825))
        self.assertIsNone(pm.lookup("Lucknow", "Awadh Choraha"))           # 500 km away: in Jaipur
        self.assertIsNone(pm.lookup("Agra", "Imperial Hotel"))             # 0,0
        self.assertIsNone(pm.lookup("Lucknow", "Somewhere else entirely"))
        self.assertEqual([r["name"] for r in pm.rejected], ["Awadh Choraha"])

    def test_read_export(self):
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, "pm.csv")
            with open(p, "w", encoding="utf-8") as f:
                f.write(",,,,Mahalaxmi Travels,,,,,\n,,,,Pickup Master,,,,,\n\n"
                        "City Name,Pickup Name,Pickup Short URL,LandMark,PickupAddress,Phone Number,Is Active,"
                        "Latitude,Longitude,Lat-Long Filter\n"
                        "Gurgaon,(Next Day) IFFCO CHOWK - IFFCO CHOWK,u,l,a,1,Active,28.472165,77.072512,With Lat-Long\n"
                        "Jaipur,Kanota - Kanota,u,l,a,1,Active,,,Without Lat-Long\n")
            pm = pickups.PickupMaster.read(p)
            self.assertEqual(pm.lookup("gurgaon", "(Next Day) IFFCO CHOWK"), (28.472165, 77.072512))
            self.assertIsNone(pm.lookup("Jaipur", "Kanota"))

    def test_schedule_rows_use_lookup_last(self):
        svcs = b2c.discover(FakeSite(), "2026-12-12", log=lambda m: None)
        coords = {("Jaipur", "Jaipur Stand"): (26.92, 75.79), ("Varanasi", "Varanasi Circle"): (25.30, 82.95)}
        ov = {"30": {"skip": False, "coords": (25.31, 82.96)}}
        rows, check = its.schedule_rows(svcs, ov, lambda city, name: coords.get((city, name)))
        self.assertEqual([(r["stop"], r["lat"]) for r in rows], [("Jaipur: Jaipur Stand", 26.92),
                                                                ("Varanasi: Varanasi Circle", 25.31)])
        self.assertEqual({c["point_id"]: c["source"] for c in check}, {"10": "pickup master", "20": "", "30": "override"})


class Loading(unittest.TestCase):
    """What reaches Garage Saathi's tables: only services with two or more stops whose times run forward."""

    def rows(self):
        base = {"route": "Jaipur → Agra", "kind": "boarding", "point_id": None, "lat": 26.9, "lng": 75.8}
        return [dict(base, service_id="1", seq=0, stop="Jaipur", time="18:00", day=0),
                dict(base, service_id="1", seq=1, stop="Agra", time="23:30", day=0),
                dict(base, service_id="2", seq=0, stop="Alone", time="10:00", day=0),
                dict(base, service_id="3", seq=0, stop="A", time="18:00", day=0),
                dict(base, service_id="3", seq=1, stop="B", time="17:00", day=0)]

    def test_loadable_keeps_only_ordered_services_with_two_stops(self):
        out = store.loadable(self.rows(), log=lambda m: None)
        self.assertEqual(sorted({r["service_id"] for r in out}), ["1"])

    def test_cli_import_from_cache_writes_bt_tables(self):
        import sync_server as S
        import bustime_store as B
        svc = Building().services({"3309": (23.03, 72.50), "830": (23.02, 72.57), "6": (23.01, 72.58)})
        with tempfile.TemporaryDirectory() as d:
            cache = os.path.join(d, "services.json")
            with open(cache, "w", encoding="utf-8") as f:
                json.dump(svc, f)
            code = store.main(["import", "--cache", cache], log=lambda m: None)
        self.assertEqual(code, 0)
        self.assertEqual([s["service_id"] for s in B.services(S.db())], ["110116"])
        self.assertEqual(len(B.stop_rows(S.db(), "110116")), 3)
        self.assertEqual(B.services(S.db())[0]["start"], "02:30")       # the route's own start, for redBus matching

    def test_cli_check_writes_nothing(self):
        import sync_server as S
        svc = Building().services({"3309": (23.03, 72.50)})
        with tempfile.TemporaryDirectory() as d:
            cache = os.path.join(d, "services.json")
            with open(cache, "w", encoding="utf-8") as f:
                json.dump(svc, f)
            before = S.db().execute("SELECT COUNT(*) FROM bt_stops").fetchone()[0]
            self.assertEqual(store.main(["check", "--cache", cache], log=lambda m: None), 0)
            self.assertEqual(S.db().execute("SELECT COUNT(*) FROM bt_stops").fetchone()[0], before)


if __name__ == "__main__":
    unittest.main()
