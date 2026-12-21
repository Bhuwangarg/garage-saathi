#!/usr/bin/env python3
"""NaN and Infinity are refused on the way in, and never go out as a bare NaN.

The server-bugs report of 17 Dec, C2: `json.loads` accepts NaN, Infinity and -Infinity, so any
login, a conductor included, could push a record holding one and get `applied: 1`. The server
stored it as sent, and `json.dumps` wrote it back out as a bare `NaN`, which is not JSON: every
browser's `res.json()` throws on it, so each device that pulled the record stopped syncing, and on
Postgres the jsonb predicates refused the row too. The GPS feed could store one the same way
(report section 10, lead 3).

What must hold:
  - a request body holding NaN, Infinity or -Infinity is answered 400, and nothing in it is stored;
  - a pushed record holding a number too large to be finite (1e400 reads as infinity) is refused on
    its own, by name, and the rest of its batch lands;
  - /gps/ingest keeps only pings whose lat, lng, speed and odometer are finite numbers or absent,
    says how many it refused, and still keeps the rest of the batch; and the same for a ping whose
    registration (or device id) is not text, which made norm_reg raise and lost the whole batch
    (V2's report);
  - and no response carries a bare NaN, even for a row stored before this fix: the number goes out
    as null, and the pull still answers with its cursor past that row.

Runs a real server on loopback against a throwaway SQLite file, on a port the OS picks.

    /usr/bin/python3 test_nonfinite.py
"""
import json
import os
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request
import uuid

# A provider token made up for this run, so none is written in this file.
PROVIDER = "test-" + uuid.uuid4().hex
os.environ["DB_PATH"] = tempfile.mktemp(suffix=".db")
os.environ["UPLOADS_DIR"] = tempfile.mkdtemp(prefix="gs-nonfinite-up-")
os.environ["GPS_INGEST_TOKEN"] = PROVIDER
os.environ.pop("ENABLE_DEMO_SEED", None)
for _k in ("DATABASE_URL", "TURSO_URL", "TURSO_DATABASE_URL"):
    os.environ.pop(_k, None)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import sync_server as S  # noqa: E402

FAILS = []
BASE = ""                          # set once the server is listening


def check(label, cond, detail=""):
    print("  %s  %s" % ("ok " if cond else "FAIL", label))
    if not cond:
        if detail:
            print("        " + detail)
        FAILS.append(label)


def strict(raw):
    """Parse the way a browser does: NaN, Infinity and -Infinity are not JSON."""
    def refuse(name):
        raise ValueError("a bare %s, which is not JSON" % name)
    return json.loads(raw, parse_constant=refuse)


def req(method, path, body=None, token=None, raw=None, auth=None):
    """(status, raw response bytes). (None, why) when the server closed the socket with no answer."""
    h = {"Content-Type": "application/json"}
    if token:
        h["Authorization"] = "Bearer " + token
    if auth:
        h["Authorization"] = auth
    data = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
    r = urllib.request.Request(BASE + path, data=data, method=method, headers=h)
    try:
        with urllib.request.urlopen(r, timeout=20) as resp:
            return resp.status, resp.read()
    except urllib.error.HTTPError as e:
        return e.code, e.read()
    except Exception as e:
        return None, repr(e).encode()


def parsed(raw):
    """The response as a browser reads it, or None when a browser could not read it."""
    try:
        return strict(raw)
    except ValueError:
        return None


def rec(store, rid, data, upd):
    return {"store": store, "id": rid, "data": dict(data, id=rid), "updatedAt": upd}


def stored(store, rid):
    c = S.db()
    row = c.execute("SELECT data FROM records WHERE store=? AND id=?", (store, rid)).fetchone()
    c.close()
    return row[0] if row else None


def refused_alone(body, store, rid):
    hits = [r for r in (body or {}).get("refused") or [] if r.get("store") == store and r.get("id") == rid]
    return len(hits) == 1 and isinstance(hits[0].get("reason"), str) and bool(hits[0]["reason"])


def drain(token):
    """Pull from 0 until `more` is false. (ok, records by store|id, final cursor)."""
    since, got = 0, {}
    for _ in range(50):
        st, raw = req("GET", "/pull?since=%d" % since, token=token)
        page = parsed(raw) if st == 200 else None
        if page is None:
            return False, got, since
        for r in page["records"]:
            got[r["store"] + "|" + r["id"]] = r
        since = page["maxRev"]
        if not page.get("more"):
            return True, got, since
    return False, got, since


def main():
    global BASE
    from http.server import ThreadingHTTPServer
    S.bootstrap()
    srv = ThreadingHTTPServer(("127.0.0.1", 0), S.Handler)
    BASE = "http://127.0.0.1:%d" % srv.server_address[1]
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    time.sleep(0.3)
    # Logins with PINs made up for this run, so no PIN is written in this file.
    users = {}
    for role in ("owner", "conductor", "mechanic"):
        pin = S.random_pin()
        u = S.create_user("Nonfinite " + role, role, pin)
        users[role] = (u["id"], S.do_login(u["id"], pin)["token"])
    owner, cond, mech = users["owner"][1], users["conductor"][1], users["mechanic"][1]
    cid = users["conductor"][0]
    now = S.now_ms()

    print("C2. A body holding NaN or Infinity is refused whole, and nothing in it is stored")
    for word in ("NaN", "Infinity", "-Infinity"):
        rid = "att-" + word.strip("-").lower() + ("-neg" if word.startswith("-") else "")
        body = ('{"deviceId":"x","records":[{"store":"attendance","id":"%s","updatedAt":%d,'
                '"data":{"id":"%s","userId":"%s","at":%d,"lat":%s,"lng":75.8}}]}') % (rid, now, rid, cid, now, word)
        st, raw = req("POST", "/push", raw=body.encode(), token=cond)
        err = parsed(raw)
        check("a conductor's check-in with lat %s: answered %s" % (word, st), st == 400, raw[:160].decode(errors="replace"))
        check("  ...with an error the app can show", isinstance(err, dict) and isinstance(err.get("error"), str)
              and bool(err.get("error")), raw[:160].decode(errors="replace"))
        check("  ...and nothing was stored", stored("attendance", rid) is None, stored("attendance", rid) or "")

    print("\nA number too large to be finite is refused with its record, and the rest of the batch lands")
    for name, frag in (("1e400", "1e400"), ("-1e400", "-1e400"), ("1e400 inside a parts line",
                                                                     '[{"part":"pad","qty":1e400}]')):
        bad, good = "bus-big-" + uuid.uuid4().hex[:6], "bus-ok-" + uuid.uuid4().hex[:6]
        body = ('{"records":[{"store":"buses","id":"%s","updatedAt":%d,"data":{"id":"%s","regNo":"RJ14 OK 1"}},'
                '{"store":"buses","id":"%s","updatedAt":%d,"data":{"id":"%s","odo":%s}}]}') % (
                    good, now, good, bad, now, bad, frag)
        st, raw = req("POST", "/push", raw=body.encode(), token=owner)
        out = parsed(raw)
        check("%s in one record: the batch answers 200" % name, st == 200, "%s %r" % (st, raw[:200]))
        check("  ...the record is refused by name, with a reason", refused_alone(out, "buses", bad),
              "refused %r" % ((out or {}).get("refused"),))
        check("  ...nothing of it was stored", stored("buses", bad) is None, stored("buses", bad) or "")
        check("  ...and the other record landed", stored("buses", good) is not None)

    print("\nEvery role's pull is JSON a browser can read")
    for who, tok in (("owner", owner), ("conductor", cond), ("mechanic", mech)):
        ok, _, _ = drain(tok)
        check("the %s's pull answers, and parses" % who, ok)

    print("\nA row stored before this fix goes out with null in place of the number")
    c = S.db()                         # two rows as json.dumps wrote them before this fix
    rev = c.execute("SELECT COALESCE(MAX(rev),0) FROM records").fetchone()[0] + 1
    c.execute("INSERT INTO records(store,id,data,updatedAt,rev) VALUES(?,?,?,?,?)",
              ("attendance", "att-old", '{"id":"att-old","userId":"%s","at":%d,"lat":NaN,"lng":Infinity}' % (cid, now),
               now, rev))
    c.execute("INSERT INTO records(store,id,data,updatedAt,rev) VALUES(?,?,?,?,?)",
              ("buses", "bus-old", '{"id":"bus-old","regNo":"RJ14 OLD 1","odo":-Infinity}', now, rev + 1))
    c.commit()
    c.close()
    ok, got, cursor = drain(owner)
    old = (got.get("attendance|att-old") or {}).get("data") or {}
    check("the owner's pull answers, and parses", ok)
    check("  ...the old row is in it, its numbers null", "attendance|att-old" in got and old.get("lat") is None
          and "lat" in old and old.get("lng") is None, "got %r" % (old,))
    check("  ...and so is the other", ((got.get("buses|bus-old") or {}).get("data") or {}).get("odo", "missing") is None)
    check("  ...and the cursor is past them both", cursor >= rev + 1, "cursor %s, rows at revs %s and %s"
          % (cursor, rev, rev + 1))
    st, raw = req("POST", "/push", {"records": [rec("buses", "bus-old", {"regNo": "RJ14 OLD 1", "odo": 5}, 1)]},
                  token=owner)
    out = parsed(raw)
    stale = [r for r in (out or {}).get("refused") or [] if r.get("id") == "bus-old"]
    check("a stale push of that row is refused with the server's copy, which parses (answered %s)" % st,
          out is not None and len(stale) == 1 and stale[0].get("reason") == "stale"
          and ((stale[0].get("server") or {}).get("data") or {}).get("odo", "missing") is None,
          raw[:200].decode(errors="replace"))
    # A write that leaves the field out gets the stored value merged back in, so the stored NaN used to be
    # written again with it, and stay for good.
    st, raw = req("POST", "/push", {"records": [rec("buses", "bus-old", {"regNo": "RJ14 OLD 2"}, now + 1000)]},
                  token=owner)
    text = stored("buses", "bus-old") or "{}"
    row = parsed(text.encode())
    check("the next write of that row stores it as JSON, the number null (answered %s)" % st,
          st == 200 and isinstance(row, dict) and row.get("regNo") == "RJ14 OLD 2" and row.get("odo", "missing") is None,
          text[:200])

    print("\nThe GPS feed: a ping that is not a finite position, or whose registration is not text, is refused, "
          "and the rest of the batch kept")
    auth = "Bearer " + PROVIDER

    def ping(reg, **kw):
        e = {"deviceId": "AIRFI-" + reg[-4:], "vehicleReg": reg, "lat": 26.91, "lng": 75.79, "speedKph": 40,
             "ignition": True, "odometerKm": 120000, "timestamp": "2026-12-18T10:00:00Z"}
        e.update(kw)
        return e
    st, raw = req("POST", "/gps/ingest", raw=b'{"events":[{"vehicleReg":"RJ14 GP 0001","lat":NaN,"lng":75.79}]}',
                  auth=auth)
    check("a feed body holding NaN is answered 400", st == 400, "%s %r" % (st, raw[:160]))
    st, raw = req("POST", "/gps/ingest", {"events": "RJ14 GP 0001"}, auth=auth)
    check("events that are not a list are answered 400", st == 400, "%s %r" % (st, raw[:160]))
    bad = [
        ("lat written as \"NaN\"", ping("RJ14 GP 1001", lat="NaN")),
        ("lng written as \"Infinity\"", ping("RJ14 GP 1002", lng="Infinity")),
        ("lat that is not a number", ping("RJ14 GP 1003", lat="north")),
        ("an event that is not an object", "RJ14 GP 1004"),
        ("a registration that is a number", ping("RJ14 GP 1005", vehicleReg=1217)),
        ("a registration that is an object", ping("RJ14 GP 1006", vehicleReg={"reg": "RJ14 GP 1006"})),
        ("no registration and a device id that is a list", ping("RJ14 GP 1007", vehicleReg=None,
                                                                 deviceId=["AIRFI-1007"])),
    ]
    for name, e in bad:
        good = ping("RJ14 GP %04d" % (2000 + len(name)))
        st, raw = req("POST", "/gps/ingest", {"events": [good, e]}, auth=auth)
        out = parsed(raw)
        check("a batch with %s: answered 200" % name, st == 200, "%s %r" % (st, raw[:160]))
        check("  ...one kept, one refused", isinstance(out, dict) and out.get("accepted") == 1
              and out.get("refused") == 1, "got %r" % (out,))
        c = S.db()
        saved = c.execute("SELECT COUNT(*) FROM gpslive WHERE reg=?", (S.norm_reg(good["vehicleReg"]),)).fetchone()[0]
        c.close()
        check("  ...and the kept one is saved for after a restart", saved == 1)
    for name, field, number in (("a speed of 1e400", "speedKph", "1e400"),
                                ("an odometer of 1e400", "odometerKm", "1e400"),
                                ("a speed of 1 and 400 zeros, a whole number too big for a float", "speedKph",
                                 "1" + "0" * 400)):
        body = '{"events":[%s,%s]}' % (json.dumps(ping("RJ14 GP 3001")),
                                       json.dumps(ping("RJ14 GP 3002", **{field: 0})).replace(
                                           '"%s": 0' % field, '"%s": %s' % (field, number)))
        st, raw = req("POST", "/gps/ingest", raw=body.encode(), auth=auth)
        out = parsed(raw)
        check("a batch with %s: answered 200, one kept, one refused" % name,
              st == 200 and isinstance(out, dict) and out.get("accepted") == 1 and out.get("refused") == 1,
              "%s %r" % (st, raw[:160]))
    for reg in ("RJ14GP1001", "RJ14GP1002", "RJ14GP1003", "RJ14GP3002"):
        check("  %s is not on the live map" % reg, S.norm_reg(reg) not in S.LIVE_GPS)
    st, raw = req("GET", "/gps/latest?reg=RJ14GP3001", auth=auth)
    check("the kept ping reads back, as JSON a browser can read", st == 200 and parsed(raw) is not None,
          "%s %r" % (st, raw[:160]))
    c = S.db()                         # a position the feed stored before this fix, as json.dumps wrote it
    c.execute("INSERT INTO gpslive(reg,data,at) VALUES(?,?,?)", (
        "RJ14GP9999", '{"lat": NaN, "lng": Infinity, "speedKph": 0.0, "reg": "RJ14 GP 9999", "lastPing": %d}' % now,
        now))
    c.commit()
    c.close()
    st, raw = req("GET", "/gps/latest?reg=RJ14GP9999", auth=auth)
    got = parsed(raw)
    check("a position already held with NaN in it reads back with null, not a bare NaN",
          st == 200 and isinstance(got, dict) and got.get("lat", "missing") is None and got.get("lng", "missing") is None,
          "%s %r" % (st, raw[:160]))
    ok, _, _ = drain(owner)
    check("and the owner's pull, gpsevents and all, still parses", ok)

    srv.shutdown()
    print("\nRESULT: " + ("ALL PASS" if not FAILS else "%d FAILED -> %s" % (len(FAILS), FAILS)))
    return 1 if FAILS else 0


if __name__ == "__main__":
    sys.exit(main())
