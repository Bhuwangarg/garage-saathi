#!/usr/bin/env python3
"""The crew hazri through the server's own paths: push(), pull() and the real Handler.

docs/v2/plan/crew-hazri-contract.md is the spec, and crew-hazri-backend-slices.md H5 names the fourteen checks here.
The rules themselves are tested where they live (test_hazri_rules.py, test_hazri_close.py, test_hazri_month.py);
what is held here is that sync_server.py calls them, at the right moment. Above all the order of two things at 06:00:
the night that ended is stored before the write that changes the board is applied.

The clock is S.now_ms, set by hand. The database is a throwaway SQLite file and the port is the kernel's to choose.
test_hazri_pg.py runs some of these again on Postgres.

    /usr/bin/python3 test_hazri_server.py
"""
import contextlib
import http.client
import io
import json
import os
import sys
import tempfile
import threading
from http.server import ThreadingHTTPServer

os.environ.setdefault("DB_PATH", tempfile.mktemp(suffix=".db"))
os.environ["RATE_LIMIT_OFF"] = "1"
os.environ["HAZRI_FIRST_NIGHT"] = "2026-12-26"
os.environ.pop("ENABLE_DEMO_SEED", None)
os.environ.pop("HAZRI_HISTORY_DAYS", None)
if not os.environ.get("GS_HAZRI_ON_PG"):
    for _k in ("DATABASE_URL", "TURSO_URL", "TURSO_DATABASE_URL"):
        os.environ.pop(_k, None)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import hazri_close  # noqa: E402
import hazri_rules as R  # noqa: E402
import sync_server as S  # noqa: E402
import v2_perms as P  # noqa: E402

FAILS = []
NIGHT = "2026-12-26"
HOUR, MIN = 3600000, 60000
END = R.night_end(NIGHT)                        # 27 Dec 06:00 IST
EVENING = R.night_start(NIGHT) + 15 * HOUR      # 26 Dec 21:00 IST
ONE_AM = R.night_start(NIGHT) + 19 * HOUR       # 27 Dec 01:00 IST
NOW = [EVENING]
S.now_ms = lambda: NOW[0]
S._gate_alert = lambda check_: None


def who(uid, role):
    return {"id": uid, "name": "Test " + uid[2:], "role": role}


OWNER, SUP, CM = who("u-own", "owner"), who("u-sup", "supervisor"), who("u-cm", "crewmanager")
OFFICE, STORE, MECH = who("u-off", "office"), who("u-st", "store"), who("u-mech", "mechanic")
DRIVER, COND = who("u-drv", "driver"), who("u-cond", "conductor")
EVERYBODY = (OWNER, SUP, CM, OFFICE, STORE, MECH, DRIVER, COND)


def check(label, cond, detail=""):
    print("  %s  %s" % ("ok " if cond else "FAIL", label))
    if not cond:
        if detail:
            print("        %s" % (detail,))
        FAILS.append(label)


def quietly(fn, *args, **kw):
    """The server's own print lines are kept off this report."""
    with contextlib.redirect_stdout(io.StringIO()):
        return fn(*args, **kw)


def sql(q, args=()):
    with S._lock:
        c = S.db()
        rows = c.execute(q, args).fetchall() if q.lstrip().upper().startswith("SELECT") else c.execute(q, args) and []
        c.commit()
        c.close()
    return rows


def server_write(store, data, rid=None):
    """Straight into the table, with no rule asked and no night closed."""
    with S._lock:
        c = S.db()
        rev = c.execute("SELECT COALESCE(MAX(rev),0) FROM records").fetchone()[0]
        S._upsert_record(c, store, rid or data["id"], dict(data), NOW[0], rev)
        c.commit()
        c.close()


def stored(store, rid):
    got = sql("SELECT data FROM records WHERE store=? AND id=?", (store, rid))
    return json.loads(got[0][0]) if got else None


def crew(rid, name, bus, **kw):
    return dict({"id": rid, "name": name, "crewRole": "driver", "busId": bus, "status": "active"}, **kw)


def ticks(night, *buses):
    at = R.night_start(night) + 12 * HOUR
    return {"id": "nl-" + night, "date": night, "buses": {b: {"running": True, "at": at, "by": "u-sup"} for b in buses}}


def reset(at=EVENING, lists=(NIGHT,)):
    """An empty garage with two buses and four people, both buses ticked for the nights in `lists`."""
    NOW[0] = at
    for t in ("records", "changelog"):
        sql("DELETE FROM " + t)
    sql("DELETE FROM sys WHERE k='hazriFirstNight'")
    S._hazri_memo = hazri_close.Memo()
    server_write("buses", {"id": "b1", "regNo": "RJ14AA0001"})
    server_write("buses", {"id": "b2", "regNo": "RJ14AA0002"})
    server_write("drivers", crew("d-arun", "Test Arun", "b1", driverSlot=1))
    server_write("drivers", crew("d-bala", "Test Bala", "b1", driverSlot=2))
    server_write("drivers", crew("d-chand", "Test Chand", "b1", crewRole="conductor"))
    server_write("drivers", crew("d-deep", "Test Deep", "b2", driverSlot=1))
    for night in lists:
        server_write("nightlist", ticks(night, "b1", "b2"))


def entry(eid, crew_id="d-arun", mark="absent", night=NIGHT, **kw):
    return dict({"id": "hz-%s-%s" % (night, eid), "night": night, "crewId": crew_id, "mark": mark, "busId": None,
                 "seat": None, "until": None, "reason": None, "item": None, "answer": None, "buses": None,
                 "over": [], "via": "night", "madeAt": NOW[0]}, **kw)


def send(actor, store, data):
    """One record through push(), as a phone sends it."""
    data = json.loads(json.dumps(data))
    return quietly(S.push, [{"store": store, "id": data["id"], "data": data, "updatedAt": NOW[0] + 1}], actor)


def mark(actor, data):
    return send(actor, "hazri", data)


def why(res):
    return [x["reason"] for x in res["refused"]]


def pull(actor, **kw):
    return quietly(S.pull, 0, actor=actor, **kw)


def hazri_ids(actor, **kw):
    return sorted(r["id"] for r in pull(actor, **kw)["records"] if r["store"] == "hazri")


def settled(night=NIGHT):
    entries = [json.loads(d) for d, in sql("SELECT data FROM records WHERE store='hazri' AND id LIKE ?",
                                            ("hz-%s-%%" % night,))]
    return R.settle(stored("hazri", "hn-" + night), entries, None, NOW[0])


PORT = [0]


def ask(method, path, actor=None, body=None):
    """(status, body) from the real Handler."""
    head = {}
    if actor:
        head["Authorization"] = "Bearer " + S._make_token(actor["id"], "salt")
    c = http.client.HTTPConnection("127.0.0.1", PORT[0], timeout=30)
    c.request(method, path, body=None if body is None else json.dumps(body), headers=head)
    r = c.getresponse()
    out = r.status, json.loads(r.read() or b"{}")
    c.close()
    return out


GOOD = {k: ({"ok": True, "photo": "/uploads/%s.jpg" % k} if ph else {"ok": True}) for k, ph in S.GATE_ITEMS}
AC_FAILED = dict(GOOD, ac={"ok": False, "note": "not cold", "photo": ""})


def gate(rid, bus, driver, status, items, **kw):
    return dict({"id": rid, "busId": bus, "driverId": driver, "status": status, "items": items,
                 "startedAt": NOW[0], "at": NOW[0], "photo": "/uploads/s.jpg", "date": "2026-12-26"}, **kw)


# ---------------------------------------------------------------------------------------------------------------------
def roles():
    print("\n1. the write roles")
    check("1a WRITE_ROLES['hazri'] is HAZRI_ROLES", S.WRITE_ROLES["hazri"] == P.HAZRI_ROLES)
    check("1b perms_ok() holds", S.perms_ok())
    was = S.WRITE_ROLES["hazri"]
    S.WRITE_ROLES["hazri"] = set(was) | {"office"}
    try:
        check("1c perms_ok() is false with the office among the writers", not S.perms_ok())
    finally:
        S.WRITE_ROLES["hazri"] = was


def refusals():
    print("\n2. who may write what, and whose word the stamps are")
    reset()
    for actor in (OFFICE, DRIVER):
        r = mark(actor, entry("no01"))
        check("2a the %s is refused" % actor["role"], why(r) == ["role may not write this store"], r)
    forged = entry("cm01", by="u-own", byRole="owner", byName="Somebody", receivedAt=1, at=1, late=True)
    r = mark(CM, forged)
    got = stored("hazri", forged["id"]) or {}
    check("2b a crew manager's entry is stored with the server's by, byRole, byName and receivedAt",
          not r["refused"] and (got.get("by"), got.get("byRole"), got.get("byName"), got.get("receivedAt"), got.get("at"))
          == ("u-cm", "crewmanager", "Test cm", NOW[0], R.night_start(NIGHT)) and "late" not in got, (r, got))
    r = mark(OWNER, {"id": "hn-" + NIGHT, "night": NIGHT})
    check("2c the owner may not write a stored night",
          why(r) == ["the server writes the stored night and the month"] and not stored("hazri", "hn-" + NIGHT), r)


def replay():
    print("\n3. sent twice")
    reset()
    e = entry("tw01")
    mark(SUP, e)
    first = stored("hazri", e["id"])
    NOW[0] += MIN
    r = mark(SUP, e)
    check("3a the same entry again is not refused and is stored once",
          not r["refused"] and r["applied"] == 1 and stored("hazri", e["id"]) == first
          and len(sql("SELECT id FROM records WHERE store='hazri'")) == 1, r)
    r = mark(SUP, dict(e, mark="off"))
    check("3b a different entry under the same id is refused",
          why(r) == ["a hazri mark cannot be changed or deleted once written"]
          and stored("hazri", e["id"]) == first, r)
    # What the phone's start-up relies on (v2/sync.js requeueMarks): a mark the server took comes back to the phone
    # with its receivedAt, which it does only if it is stamped above the phone's own copy (v2/pullapply.js keeps the
    # newer); and the copy the phone still has, sent again with its own old stamp, is taken as the same, not refused.
    e2 = entry("tw02", crew_id="d-bala")
    sent = NOW[0] + 1
    mark(SUP, e2)
    back = [x for x in pull(SUP)["records"] if x["id"] == e2["id"]]
    check("3c a mark taken is stamped above the phone's stamp and comes back with its receivedAt",
          len(back) == 1 and back[0]["updatedAt"] > sent and back[0]["data"].get("updatedAt") > sent
          and back[0]["data"].get("receivedAt") is not None, (sent, back))
    was = stored("hazri", e2["id"])
    NOW[0] += MIN
    r = quietly(S.push, [{"store": "hazri", "id": e2["id"], "data": json.loads(json.dumps(e2)), "updatedAt": sent}], SUP)
    check("3d the phone's copy sent again with its own old stamp is not refused and changes nothing",
          not r["refused"] and stored("hazri", e2["id"]) == was, r)


def scope():
    print("\n4. who is sent what")
    reset()
    server_write("hazri", {"id": "hn-" + NIGHT, "night": NIGHT, "people": {}})
    server_write("hazri", {"id": "hm-2026-12", "month": "2026-12"})
    server_write("hazri", entry("sc01"))
    old = "hn-" + R.add_nights(NIGHT, -100)
    server_write("hazri", {"id": old, "night": old[3:], "people": {}})
    recent = ["hm-2026-12", "hn-" + NIGHT, "hz-%s-sc01" % NIGHT]
    for actor in EVERYBODY:
        may = actor["role"] in P.HAZRI_ROLES
        got, only = hazri_ids(actor), hazri_ids(actor, only=["hazri"])
        check("4a the %s is sent %s" % (actor["role"], "the three recent records" if may else "no hazri record"),
              got == only == (recent if may else []), (got, only))
    real, seen = R.kept, []
    R.kept = lambda rid, now, days: (seen.append(rid), real(rid, now, days))[1]
    try:
        hazri_ids(OWNER)
        hazri_ids(OWNER, only=["hazri"])
    finally:
        R.kept = real
    check("4b a night 100 nights old is not read: the SQL left it out",
          old not in seen and "hn-" + NIGHT in seen, sorted(set(seen)))
    check("4c ...and the backstop would not send it either",
          S.redact_for(OWNER, {"store": "hazri", "id": old, "data": {"id": old}}) is None)


def stamps():
    print("\n5. the gate check's stamps")
    for n, (label, off) in enumerate((("4 minutes fast", 4 * MIN), ("15 minutes slow", -15 * MIN),
                                      ("set to yesterday", -24 * HOUR))):
        reset(ONE_AM)
        rid = "g%d" % n
        r = send(SUP, "gatechecks", gate(rid, "b1", "d-arun", "open", {}, startedAt=ONE_AM + off,
                                         night="2030-01-01", boardAt=1, board={"d1": "nobody"}))
        got = stored("gatechecks", rid) or {}
        check("5a a phone %s: night is %s, and the board is read at the server's time" % (label, NIGHT),
              not r["refused"] and got.get("night") == NIGHT and got.get("boardAt") == ONE_AM
              and got.get("receivedAt") == ONE_AM and (got.get("board") or {}).get("d1") == "d-arun", (r, got))
    reset(ONE_AM)
    r = send(SUP, "gatechecks", gate("g9", "b1", "d-arun", "open", {}, startedAt=ONE_AM + 15 * MIN))
    check("5b 15 minutes fast is refused and nothing stored",
          why(r) == ["a gate check needs a real start time"] and not stored("gatechecks", "g9"), r)

    reset(ONE_AM)
    send(SUP, "gatechecks", gate("g1", "b1", "d-arun", "awaiting", AC_FAILED))
    sent = stored("gatechecks", "g1")
    server_write("drivers", crew("d-bala", "Test Bala", None))
    NOW[0] += 10 * MIN
    decided = dict({k: v for k, v in sent.items() if k not in hazri_close.GATE_STAMPS}, status="approved",
                   decision={"reason": "cold enough now"})
    r = send(OWNER, "gatechecks", decided)
    got = stored("gatechecks", "g1")
    check("5c another manager's go, without the stamps, is accepted and the board read again",
          not r["refused"] and got["status"] == "approved" and got["boardAt"] == NOW[0] and got["board"]["d2"] is None
          and got["night"] == NIGHT and got["receivedAt"] == ONE_AM and sent["board"]["d2"] == "d-bala", (r, got))
    logged = [json.loads(f) for f, in sql("SELECT fields FROM changelog WHERE store='gatechecks' AND recid='g1'")]
    check("5d the owner's line for that go names what he did, and none of the server's stamps",
          len(logged) == 1 and "status" in logged[0]
          and not set(logged[0]) & set(hazri_close.GATE_STAMPS), logged)

    # Passed at 21:00, the phone went dark, and its first push lands at 07:00 the next morning.
    nxt = R.add_nights(NIGHT, 1)
    reset(EVENING, lists=(NIGHT, nxt))
    NOW[0] = END + HOUR
    r = send(SUP, "gatechecks", gate("g-late", "b1", "d-arun", "released", GOOD, startedAt=EVENING))
    got = stored("gatechecks", "g-late") or {}
    NOW[0] = R.night_end(nxt) + MIN
    pull(OWNER)
    bus = ((stored("hazri", "hn-" + nxt) or {}).get("buses") or {}).get("b1") or {}
    check("5e a check that first lands after 06:00 keeps the night it was started in, and is not the next night's",
          not r["refused"] and got.get("night") == NIGHT and got.get("receivedAt") == END + HOUR
          and bus.get("counted") == "end" and bus.get("checks") == [], (r, got, bus))


def before_write():
    print("\n6. the night is stored before the write that moves the board")
    reset(END + 30000)
    r = send(SUP, "drivers", crew("d-arun", "Test Arun", None))
    moved = stored("drivers", "d-arun")
    pull(OWNER)
    night = stored("hazri", "hn-" + NIGHT) or {}
    man = (night.get("people") or {}).get("d-arun") or {}
    check("6a taken off his seat at 06:00:30, the stored night still has him on duty from the 06:00 board",
          not r["refused"] and not moved.get("busId") and man.get("mark") == "duty" and man.get("busId") == "b1",
          (r, man))


def lazy():
    print("\n7. whoever asks first stores it, and /health says so")
    reset(END - MIN)
    pull(OWNER)
    check("7a before 06:00 nothing is stored", stored("hazri", "hn-" + NIGHT) is None)
    NOW[0] = END + 1000
    got = hazri_ids(OWNER)
    check("7b a pull after 06:00 stores the night and carries it", got == ["hn-" + NIGHT], got)

    reset(END + 20 * MIN)
    server_write("drivers", crew("d-arun", "Test Arun", "b1", driverSlot=1))
    real = R.propose_night

    def broken(inp):
        raise KeyError("made to fail")
    R.propose_night = broken
    try:
        code, body = quietly(ask, "GET", "/health")
        r = send(SUP, "drivers", crew("d-deep", "Test Deep", None))
    finally:
        R.propose_night = real
    check("7c /health at 06:20 with the night unstored: 200, hazri.ok false",
          code == 200 and body["hazri"]["ok"] is False and body["hazri"]["behind"] == 1, (code, body.get("hazri")))
    check("7d a night that cannot be stored costs the push nothing",
          not r["refused"] and not stored("drivers", "d-deep").get("busId"), r)
    NOW[0] += 61000
    code, body = quietly(ask, "GET", "/health")
    check("7e once stored, hazri.ok is true",
          body["hazri"]["ok"] is True and body["hazri"]["last"] == NIGHT and bool(stored("hazri", "hn-" + NIGHT))
          and body["permsOk"] is True, body.get("hazri"))

    # The owner moves HAZRI_FIRST_NIGHT three nights earlier (contract §2, §14), and a fresh container starts on it.
    earlier = R.add_nights(NIGHT, -3)
    os.environ["HAZRI_FIRST_NIGHT"] = earlier
    try:
        S._hazri_memo = hazri_close.Memo()
        h = quietly(S._hazri_health)
        check("7f the first night moved earlier: /health counts the three nights with no record, and is not ok",
              h.get("first") == earlier and h.get("behind") == 3 and h.get("ok") is False, h)
        got = hazri_ids(OWNER)
        h = quietly(S._hazri_health)
        check("7g the next request stores them, and /health is ok again",
              got == ["hn-" + R.add_nights(earlier, k) for k in range(4)] and h.get("behind") == 0
              and h.get("ok") is True, (got, h))
    finally:
        os.environ["HAZRI_FIRST_NIGHT"] = NIGHT


def ended():
    print("\n8. a night that has ended")
    reset(END + HOUR)
    pull(OWNER)
    r = mark(SUP, entry("en01", mark="leave"))
    check("8a a change without a reason is refused",
          why(r) == ["a change to a night that has ended needs a reason"], r)
    r = mark(SUP, entry("en02", mark="leave", item="seated:d-arun", answer=0))
    check("8b an item that is not on the night is no way round it",
          why(r) == ["a change to a night that has ended needs a reason"], r)
    late = entry("en03", mark="leave", madeAt=EVENING)
    r = mark(SUP, late)
    items = [i["id"] for i in settled()["items"]]
    check("8c a mark made in time and arriving late is stored late, and waits as an item",
          not r["refused"] and stored("hazri", late["id"])["late"] is True and "late:" + late["id"] in items,
          (r, items))

    # A night nobody set a list for: Off through "which ran" is what that answer writes, and no more.
    reset(END + HOUR, lists=())
    pull(OWNER)
    a = mark(SUP, entry("un00", crew_id=None, mark=None, item="unset", answer=0))
    r = mark(CM, entry("un01", "d-deep", "off", item="unset", answer=1))
    check("8d after 'all ran', Off for a man on a bus that ran is a change, and needs a reason",
          not a["refused"] and why(r) == ["a change to a night that has ended needs a reason"]
          and settled()["people"]["d-deep"]["mark"] == "duty", (a, r))
    batch = [entry("un02", crew_id=None, mark=None, item="unset", answer=1, buses=["b1"], via="ran"),
             entry("un03", "d-deep", "off", item="unset", answer=1, via="ran")]
    r = quietly(S.push, [{"store": "hazri", "id": e["id"], "data": e, "updatedAt": NOW[0] + 1} for e in batch], CM)
    check("8e the phone's 'which ran' with b2 unticked and Off for the man on b2, in one push: both taken",
          r["applied"] == 2 and not r["refused"] and settled()["people"]["d-deep"]["mark"] == "off", r)


def two_marks():
    print("\n9. two different marks")
    reset()
    a = mark(SUP, entry("m001", mark="absent"))
    NOW[0] += MIN
    b = mark(CM, entry("m002", mark="off"))
    NOW[0] = END + HOUR
    pull(OWNER)
    night = stored("hazri", "hn-" + NIGHT) or {}
    items = [i["id"] for i in night.get("items") or ()]
    check("9a both land and the stored night holds marks:<crewId>",
          not a["refused"] and not b["refused"] and "marks:d-arun" in items, (a, b, items))


def close():
    print("\n10. Close")
    nights = [R.add_nights(NIGHT, n) for n in range(6)]          # 26 to 31 December
    reset(lists=nights)
    mark(SUP, entry("m001", mark="absent"))
    NOW[0] += MIN
    mark(CM, entry("m002", mark="off"))
    NOW[0] = R.night_end("2026-12-31") + MIN
    body = {"month": "2026-12"}
    code, _ = quietly(ask, "POST", "/hazri/close", None, body)
    check("10a no session: 401", code == 401, code)
    for actor in (SUP, CM):
        code, _ = quietly(ask, "POST", "/hazri/close", actor, body)
        check("10b the %s: 403" % actor["role"], code == 403, code)
    code, out = quietly(ask, "POST", "/hazri/close", OWNER, body)
    check("10c with an item open: 409 items_open, naming the night",
          code == 409 and out.get("error") == "items_open" and out.get("nights") == [{"date": NIGHT, "n": 1}]
          and not stored("hazri", "hm-2026-12"), (code, out))
    r = mark(OWNER, entry("m003", mark="off", item="marks:d-arun", answer=0, over=[]))
    code, out = quietly(ask, "POST", "/v1/hazri/close", OWNER, body)
    record = out.get("record") or {}
    check("10d once answered: 200 with the record",
          not r["refused"] and code == 200 and out.get("already") is False and record.get("id") == "hm-2026-12"
          and record.get("rev", 0) > 0 and record["data"]["people"]["d-arun"]["off"] == 1
          and stored("hazri", "hm-2026-12") is not None, (r, code, out))
    code, again = quietly(ask, "POST", "/hazri/close", OWNER, body)
    check("10e closed again: 200, already",
          code == 200 and again.get("already") is True and again["record"]["rev"] == record.get("rev"), (code, again))
    closed_at = NOW[0]
    NOW[0] += HOUR
    r = mark(SUP, entry("m004", "d-bala", "leave", reason="was at home"))
    check("10f a supervisor's change made after the close is refused",
          why(r) == ["this month is closed; only the owner can change it"], r)
    before = entry("m005", "d-bala", "leave", reason="was at home", madeAt=closed_at - MIN)
    r = mark(SUP, before)
    check("10g one made before it, arriving after, is stored afterClose",
          not r["refused"] and stored("hazri", before["id"]).get("afterClose") is True, r)


def month():
    print("\n11. GET /hazri/month")
    reset()
    old = "hn-2026-09-01"
    server_write("hazri", {"id": old, "night": "2026-09-01", "people": {}})
    server_write("hazri", entry("sep1", night="2026-09-01"))
    check("11a the old night is outside the window", old not in hazri_ids(OWNER))
    for path in ("/hazri/month", "/v2/data/hazri/month", "/v1/hazri/month"):
        code, out = quietly(ask, "GET", path + "?ym=2026-09", OWNER)
        ids = [x["id"] for x in out.get("records") or ()]
        check("11b %s: the owner gets the month, the old night included" % path,
              code == 200 and ids == [old, "hz-2026-09-01-sep1"] and out["firstNight"] == NIGHT
              and out["month"] == "2026-09" and out["serverTime"] == NOW[0], (code, out))
        code, _ = quietly(ask, "GET", path + "?ym=2026-09", OFFICE)
        check("11c %s: the office is refused" % path, code == 403, code)
    check("11d no session: 401, and a month that is none: 400",
          quietly(ask, "GET", "/hazri/month?ym=2026-09")[0] == 401
          and quietly(ask, "GET", "/hazri/month?ym=2026-13", OWNER) == (400, {"error": "bad_month"}))


def log():
    print("\n12. the change log")
    reset()
    mark(SUP, entry("lg01", "d-bala", "off"))
    NOW[0] = END + HOUR
    pull(OWNER)

    def lines():
        return sql("SELECT store,recid,action,about,fields FROM changelog WHERE store='hazri'")
    check("12a an entry without a reason writes no line", lines() == [], lines())
    e = entry("lg02", mark="leave", reason="phoned in")
    mark(SUP, e)
    mark(SUP, e)
    got = [(s, i, a, json.loads(about), json.loads(fields)) for s, i, a, about, fields in lines()]
    check("12b a change with a reason writes exactly one, sent twice or not",
          got == [("hazri", e["id"], "change", {"crewId": "d-arun", "date": NIGHT},
                   {"mark": ["duty", "leave"], "reason": [None, "phoned in"]})], got)

    # A mark that reached the server after the night ended, taken by answering its late: item. Taken by another than
    # its maker it asks no reason, so this line is all the owner has of a stored mark moved after the end (review
    # authorization-1). Its maker's own take needs a reason since the owner's decision of 28 Dec 2026: scene 17.
    slow = entry("lg03", "d-chand", "absent", madeAt=END - MIN)
    mark(CM, slow)
    kept_ = entry("lg04", "d-chand", None, item="late:" + slow["id"], answer=0)
    took = entry("lg05", "d-chand", "absent", item="late:" + slow["id"], answer=1)
    a, b = mark(CM, kept_), mark(SUP, took)
    mark(SUP, took)
    got = [(i, a_, json.loads(about), json.loads(fields)) for s, i, a_, about, fields in lines()
           if i in (slow["id"], kept_["id"], took["id"])]
    check("12c taking a late mark writes one line, the mark before and after; keeping the stored one writes none",
          not a["refused"] and not b["refused"] and settled()["people"]["d-chand"]["mark"] == "absent"
          and got == [(took["id"], "change", {"crewId": "d-chand", "date": NIGHT}, {"mark": ["duty", "absent"]})],
          (a, b, got))
    slow = entry("lg06", "d-deep", "duty", busId="b1", seat="d2", madeAt=END - MIN)
    mark(SUP, slow)
    took = entry("lg07", "d-deep", "duty", busId="b1", seat="d2", item="late:" + slow["id"], answer=1)
    r = mark(CM, took)
    got = [json.loads(fields) for s, i, a_, about, fields in lines() if i == took["id"]]
    check("12d one that moves him from bus to bus names the buses",
          not r["refused"] and got == [{"mark": ["duty", "duty"], "busId": ["b2", "b1"]}], (r, got))
    # what the contract says of these lines: it named #14's alone for a round after 12c and 12d were the server's
    contract = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "docs", "v2", "plan",
                                 "crew-hazri-contract.md"), encoding="utf-8").read()
    para = next((p for p in contract.split("\n## 5. ")[1].split("\n## 6. ")[0].split("\n- ") if "**The change log.**" in p), "")
    check("12e contract 5's change log says a taken late: mark writes a line, and duty to duty names the buses",
          "`late:`" in para and "`\"busId\": [" in para, para)


def late_tick():
    print("\n13. a bus ticked after midnight")
    reset(R.night_start(NIGHT) + 18 * HOUR + 30 * MIN, lists=())      # 27 Dec 00:30 IST
    r = send(SUP, "nightlist", {"id": "nl-" + NIGHT, "date": NIGHT,
                                "buses": {"b2": {"running": True, "at": NOW[0], "by": "u-sup"}}})
    NOW[0] = END + MIN
    pull(OWNER)
    night = stored("hazri", "hn-" + NIGHT) or {}
    check("13a it is on that evening's list", not r["refused"] and night.get("list") == ["b2"], (r, night.get("list")))


def held_to_released():
    print("\n14. moved from a held bus to a released one")
    reset(EVENING)
    a = send(SUP, "gatechecks", gate("g1", "b1", "d-arun", "awaiting", AC_FAILED))
    NOW[0] += MIN
    b = send(SUP, "drivers", crew("d-arun", "Test Arun", "b2", driverSlot=2))
    NOW[0] += MIN
    c = send(SUP, "gatechecks", gate("g2", "b2", "d-arun", "released", GOOD))
    NOW[0] = END + MIN
    pull(OWNER)
    night = stored("hazri", "hn-" + NIGHT) or {}
    man = (night.get("people") or {}).get("d-arun") or {}
    items = {i["id"]: i for i in night.get("items") or ()}
    held = [e["crewId"] for a_ in (items.get("held:b1") or {}).get("answers", ()) for e in a_["effects"]]
    check("14a one On duty, on the released bus, and no second place",
          not (a["refused"] or b["refused"] or c["refused"]) and man.get("mark") == "duty" and man.get("busId") == "b2"
          and man.get("rests") == "gate" and "two:d-arun" not in items and "held:b1" in items
          and "d-arun" not in held, (a, b, c, man, sorted(items)))


def revs():
    print("\n15. the revs a stored night takes")
    # Every rev is handed out under the writers' lock and above every rev before it (test_revlock.py, D4). A stored
    # night that took a rev already held, or one below the rows already there, is never sent to a phone whose cursor
    # has passed it. Nothing else here would notice: the night is stored and reads back as it should.
    reset(EVENING)
    for n in range(4):
        server_write("gpsevents", {"id": "g-rev%d" % n, "busId": "b1", "at": NOW[0]})
    before = sql("SELECT MAX(rev) FROM records")[0][0]
    NOW[0] = R.night_end(R.add_nights(NIGHT, 4)) + HOUR             # five nights due
    since = quietly(S.pull, before, actor=OWNER)
    got = sql("SELECT id, rev FROM records WHERE store='hazri' AND id LIKE ? ORDER BY id", ("hn-%",))
    every = [r for r, in sql("SELECT rev FROM records")]
    check("15a the five nights take revs above every row there before, and no rev is held twice",
          len(got) == 5 and all(rev > before for _i, rev in got) and len(every) == len(set(every)), (before, got))
    check("15b a phone whose cursor was there is sent all five",
          sorted(r["id"] for r in since["records"] if r["id"].startswith("hn-")) == [i for i, _r in got],
          sorted(r["id"] for r in since["records"]))


def nobody_on_a_bus():
    print("\n16. a garage with buses, its crew on none of them, and no list set")
    reset(lists=())
    for rid, name in (("d-arun", "Test Arun"), ("d-bala", "Test Bala"), ("d-chand", "Test Chand"), ("d-deep", "Test Deep")):
        server_write("drivers", crew(rid, name, None))
    NOW[0] = R.night_end("2026-12-31") + MIN
    code, out = quietly(ask, "POST", "/hazri/close", OWNER, {"month": "2026-12"})
    nights = [stored("hazri", "hn-" + R.add_nights(NIGHT, n)) or {} for n in range(6)]
    check("16a its six ended nights ask nothing, and the owner closes the month at once (review the-flow-5)",
          [n.get("items") for n in nights] == [[]] * 6 and code == 200 and out.get("already") is False
          and stored("hazri", "hm-2026-12") is not None, (code, out, [n.get("items") for n in nights]))


def own_late():
    print("\n17. a late mark taken by the one who made it")
    # The owner's decision of 28 Dec 2026 (contract 5 #15a): a supervisor or crew manager who takes his own late mark
    # gives a reason, as for any change to an ended night. Else a mark made after the end with an earlier madeAt, then
    # taken, moves a stored mark on one person's word. Keeping the stored mark, another's late mark and the owner: none.
    # Each check has a late mark of its own, so that only 17b reads the refusal and goes red without it.
    own = "taking a late mark you made yourself needs a reason"
    reset()
    server_write("drivers", crew("d-esha", "Test Esha", "b2", driverSlot=2))
    server_write("drivers", crew("d-faiz", "Test Faiz", "b2", crewRole="conductor"))
    NOW[0] = END + HOUR
    pull(OWNER)

    def lines(rid):
        return [json.loads(f) for f, in sql("SELECT fields FROM changelog WHERE store='hazri' AND recid=?", (rid,))]

    def item(e):
        """The late item of `e` as the night now settles: None once gone, the mark it offered being what stands."""
        return next((i for i in settled()["items"] if i["id"] == "late:" + e["id"]), None)

    def answer(eid, e, n, mark_=None, **kw):
        return entry(eid, e["crewId"], mark_, item="late:" + e["id"], answer=n, **kw)

    def man(crew_id):
        return settled()["people"][crew_id]

    # each made before 06:00 by the one named, reaching the server at 07:00
    makers = (("ol01", "d-chand", "absent", SUP), ("ol02", "d-bala", "leave", CM), ("ol03", "d-esha", "absent", SUP),
              ("ol04", "d-faiz", "leave", CM), ("ol05", "d-arun", "off", CM), ("ol06", "d-deep", "absent", OWNER))
    late = {}
    for eid, crew_id, m, actor in makers:
        late[eid] = entry(eid, crew_id, m, madeAt=END - MIN)
        late[eid + "r"] = mark(actor, late[eid])
    got = [(stored("hazri", late[eid]["id"]) or {}).get("late") is True
           and (stored("hazri", late[eid]["id"]) or {}).get("by") == actor["id"] and not late[eid + "r"]["refused"]
           for eid, _c, _m, actor in makers]
    check("17a the six are stored late, each with its maker's by", all(got), got)

    a = mark(SUP, answer("ol11", late["ol01"], 1, "absent"))
    b = mark(CM, answer("ol12", late["ol02"], 1, "leave"))
    check("17b a supervisor and a crew manager each taking his own late mark with no reason: refused, nothing moved, "
          "the items still open, no line",
          why(a) == [own] and why(b) == [own] and [x["id"] for x in a["refused"] + b["refused"]]
          == ["hz-%s-ol11" % NIGHT, "hz-%s-ol12" % NIGHT]
          and (man("d-chand")["mark"], man("d-bala")["mark"]) == ("duty", "duty")
          and item(late["ol01"])["settled"] is None and item(late["ol02"])["settled"] is None
          and lines("hz-%s-ol11" % NIGHT) == lines("hz-%s-ol12" % NIGHT) == [], (a, b))

    took = answer("ol13", late["ol03"], 1, "absent", reason="saw him leave at 23:00")
    a, again = mark(SUP, took), mark(SUP, took)
    check("17c with a reason it is a change: the mark moves, the item is gone (what it offered now stands), and one "
          "line carries the reason, sent twice or not",
          not a["refused"] and not again["refused"] and man("d-esha")["mark"] == "absent" and item(late["ol03"]) is None
          and lines(took["id"]) == [{"mark": ["duty", "absent"], "reason": [None, "saw him leave at 23:00"]}],
          (a, again, item(late["ol03"]), lines(took["id"])))

    keep = answer("ol14", late["ol04"], 0)
    a = mark(CM, keep)
    check("17d a crew manager keeping the stored mark over his own late mark: no reason, nothing moved, the item "
          "settled, no line",
          not a["refused"] and man("d-faiz")["mark"] == "duty" and item(late["ol04"])["settled"] == keep["id"]
          and lines(keep["id"]) == [], (a, item(late["ol04"])))

    other = answer("ol15", late["ol05"], 1, "off")
    a = mark(SUP, other)
    check("17e a supervisor taking the crew manager's late mark: no reason, and the line it wrote before",
          not a["refused"] and man("d-arun")["mark"] == "off" and lines(other["id"]) == [{"mark": ["duty", "off"]}],
          (a, lines(other["id"])))

    mine = answer("ol16", late["ol06"], 1, "absent")
    a = mark(OWNER, mine)
    check("17f the owner taking his own late mark: no reason",
          not a["refused"] and man("d-deep")["mark"] == "absent"
          and lines(mine["id"]) == [{"mark": ["duty", "absent"]}],
          (a, lines(mine["id"])))

    off_list = entry("ol07", "d-bala", "duty", busId="b9", seat="d1", madeAt=END - MIN)
    mark(SUP, off_list)
    was = man("d-bala")
    a = mark(SUP, answer("ol17", off_list, 1, "duty", busId="b9", seat="d1", reason="he drove the spare"))
    check("17g his own late On duty on a bus not on the list, with a reason, meets the change's bus check",
          why(a) == ["that bus was not on the night's list or let go at its gate"] and man("d-bala") == was, (a, was))


SCENES = {1: roles, 2: refusals, 3: replay, 4: scope, 5: stamps, 6: before_write, 7: lazy, 8: ended, 9: two_marks,
          10: close, 11: month, 12: log, 13: late_tick, 14: held_to_released, 15: revs, 16: nobody_on_a_bus,
          17: own_late}


def run(numbers):
    quietly(S.bootstrap)
    for u in EVERYBODY:
        sql("INSERT INTO users(id,name,role,salt,pin_hash) VALUES(?,?,?,'salt','x') ON CONFLICT(id) DO NOTHING",
            (u["id"], u["name"], u["role"]))
    server = ThreadingHTTPServer(("127.0.0.1", 0), S.Handler)
    server.RequestHandlerClass.log_message = lambda *a: None
    PORT[0] = server.server_address[1]
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        for n in numbers:
            SCENES[n]()
    finally:
        server.shutdown()
        server.server_close()


if __name__ == "__main__":
    try:
        run(sorted(SCENES))
    finally:
        for f in (S.DB, S.DB + "-wal", S.DB + "-shm"):
            if os.path.exists(f):
                os.unlink(f)
    print("\n%s" % ("FAILED: %d" % len(FAILS) if FAILS else "ok, hazri server"))
    sys.exit(1 if FAILS else 0)
