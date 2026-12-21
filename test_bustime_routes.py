#!/usr/bin/env python3
"""Bus timing's routes: who may read, who may correct, and the scheduler's door.

    GET  /bus/now   /bus/day?date=YYYY-MM-DD   /bus/fix      owner and supervisor (BUS_TIMING_ROLES)
    POST /bus/assign {date, serviceId, reg|null}              owner and supervisor
    POST /bus/map    {rbId, itsId, confirm}                   owner and supervisor
    POST /bus/tick                                            the scheduler's token only (AI_CRON_TOKEN)

Runs a real server on loopback against a throwaway SQLite file, on a port the OS picks.

    python3 test_bustime_routes.py
"""
import json, os, re, sys, tempfile, threading, time, urllib.error, urllib.request

CRON = "test-cron-token-0123456789abcdef"
os.environ["DB_PATH"] = tempfile.mktemp(suffix=".db")
os.environ["AI_CRON_TOKEN"] = CRON
os.environ.pop("ENABLE_DEMO_SEED", None)
for k in ("DATABASE_URL", "TURSO_URL", "TURSO_DATABASE_URL", "BUS_REPORT_TO"):
    os.environ.pop(k, None)
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import sync_server as S  # noqa: E402
import bustime_store as B  # noqa: E402

fails = []
BASE = ""


def check(name, cond):
    print(("  ok  " if cond else " FAIL ") + name)
    if not cond:
        fails.append(name)


def call(path, auth=None, body=None):
    req = urllib.request.Request(BASE + path, data=None if body is None else json.dumps(body).encode(),
                                 method="GET" if body is None else "POST")
    req.add_header("Content-Type", "application/json")
    if auth:
        req.add_header("Authorization", auth)
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            raw = r.read().decode()
            return r.status, (json.loads(raw) if raw else None), raw
    except urllib.error.HTTPError as e:
        raw = e.read().decode()
        try:
            return e.code, json.loads(raw), raw
        except ValueError:
            return e.code, None, raw
    except Exception:
        return 0, None, ""


def session(name, role, pin):
    u = S.create_user(name, role, pin)
    return "Bearer " + S.do_login(u["id"], pin)["token"]


def main():
    global BASE
    from http.server import ThreadingHTTPServer
    S.bootstrap()
    srv = ThreadingHTTPServer(("127.0.0.1", 0), S.Handler)
    BASE = "http://127.0.0.1:%d" % srv.server_address[1]
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    time.sleep(0.3)

    c = S.db()
    B.import_schedule(c, [
        {"service_id": "125484", "route": "Jaipur → Varanasi", "seq": 0, "stop": "Jaipur: Polovictory",
         "lat": 26.923, "lng": 75.799, "time": "18:00", "day": 0},
        {"service_id": "125484", "route": "Jaipur → Varanasi", "seq": 1, "stop": "Varanasi: Chandpur",
         "lat": 25.3176, "lng": 82.9739, "time": "11:01", "day": 1}],
        meta={"125484": {"origin": "Jaipur", "dest": "Varanasi", "start": "18:00"}})
    c.close()

    owner = session("Owner One", "owner", "4821")
    sup = session("Sup One", "supervisor", "4822")
    others = [session("Mech One", "mechanic", "4823"), session("Crew Mgr", "crewmanager", "4824"),
              session("Store One", "store", "4825")]
    today = B.today_ist()

    print("The scheduler's door")
    check("/bus/tick with no token is 401", call("/bus/tick", body={})[0] == 401)
    check("/bus/tick with a wrong token is 401", call("/bus/tick", "Bearer nope-nope-nope-nope-nope", {})[0] == 401)
    check("/bus/tick with an owner's session is 401 (the scheduler's door only)", call("/bus/tick", owner, {})[0] == 401)
    st, js, _ = call("/bus/tick", "Bearer " + CRON, {})
    check("/bus/tick with the scheduler's token runs", st == 200 and js.get("ok") is True)
    check("...and says why no mail went", "mailed" in js)

    print("Who may read")
    for path in ("/bus/now", "/bus/day?date=" + today, "/bus/fix"):
        check(path + " with no session is 401", call(path)[0] == 401)
        check(path + " for a mechanic, crew manager or store is 403", all(call(path, o)[0] == 403 for o in others))
        st, js, _ = call(path, owner)
        check(path + " for the owner is 200", st == 200 and isinstance(js, dict))
        check(path + " for a supervisor is 200", call(path, sup)[0] == 200)
    st, js, _ = call("/bus/now", owner)
    check("/bus/now carries the timetable size", js.get("services") == 1 and "trips" in js)
    check("/bus/day with a bad date is 400", call("/bus/day?date=21-12-2026", owner)[0] == 400)
    st, js, _ = call("/bus/day", owner)
    check("/bus/day with no date is today", st == 200 and js.get("date") == today)

    print("Correcting the bus")
    check("assign by a mechanic is 403", call("/bus/assign", others[0], {"date": today, "serviceId": "125484",
                                                                         "reg": "RJ14PA1023"})[0] == 403)
    check("assign to an unknown service is 400", call("/bus/assign", owner, {"date": today, "serviceId": "999",
                                                                             "reg": "RJ14PA1023"})[0] == 400)
    check("assign with a bad date is 400", call("/bus/assign", owner, {"date": "x", "serviceId": "125484",
                                                                       "reg": "RJ14PA1023"})[0] == 400)
    import datetime as _dt
    old = (_dt.date.fromisoformat(today) - _dt.timedelta(days=3)).isoformat()
    st, js, _ = call("/bus/assign", owner, {"date": old, "serviceId": "125484", "reg": "RJ14PA1023"})
    check("a bus more than two days back cannot be changed (its positions are gone)", st == 400 and "days" in js.get("error", ""))
    st, js, _ = call("/bus/assign", sup, {"date": today, "serviceId": "125484", "reg": "rj 14 pa 1023"})
    check("a supervisor sets the bus", st == 200 and js == {"ok": True, "reg": S.norm_reg("RJ14PA1023"),
                                                             "regText": "RJ14 PA 1023", "source": "office"})
    check("...stored as the office's word", B.assignments(S.db(), today)["125484"] == (S.norm_reg("RJ14PA1023"), "office"))
    st, js, _ = call("/bus/assign", owner, {"date": today, "serviceId": "125484", "reg": None})
    check("no bus ran: stored as the office's empty word", st == 200 and js["reg"] is None
          and B.assignments(S.db(), today)["125484"] == ("", "office"))

    print("Service matches")
    B.set_service_map(S.db(), "rb-77", "125484", confirmed=False)
    check("map to an unknown ITS service is 400", call("/bus/map", owner, {"rbId": "rb-77", "itsId": "1", "confirm": True})[0] == 400)
    check("map by a crew manager is 403", call("/bus/map", others[1], {"rbId": "rb-77", "itsId": "125484", "confirm": True})[0] == 403)
    check("the owner confirms", call("/bus/map", owner, {"rbId": "rb-77", "itsId": "125484", "confirm": True})[0] == 200
          and B.service_map(S.db())["rb-77"] == ("125484", True))
    check("and can say not the same", call("/bus/map", owner, {"rbId": "rb-77", "itsId": "125484", "confirm": False})[0] == 200
          and "rb-77" not in B.service_map(S.db()))

    print("Nothing private in the answers")
    for path in ("/bus/now", "/bus/day?date=" + today, "/bus/fix"):
        raw = call(path, owner)[2]
        check(path + " carries no phone number", not re.search(r"(?<!\d)[6-9]\d{9}(?!\d)", raw))

    srv.shutdown()
    print()
    if fails:
        print("%d FAILED" % len(fails))
        sys.exit(1)
    print("all ok")


if __name__ == "__main__":
    main()
