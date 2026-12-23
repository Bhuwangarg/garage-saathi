#!/usr/bin/env python3
"""A job that finds nothing new reads next to nothing from the database, and reading less changes no answer.

In December 2026 this app sent 14 GB a day out of its database; the plan allows 250 GB a month, for every project on it.
Five background jobs, asked every ten minutes, read whole lists (each job card with its photos, all 187,000 GPS events)
to find that nothing had changed, and every server that started read every photo of the crew.

One invented fleet is worked through on SQLite, and on Postgres, which production runs, when GS_TEST_PG names one on
this machine that the test may create and drop a database on. What is counted is what the database handed over. Both
must give the same answers.

    python3 test_read_traffic.py
    GS_TEST_PG=postgresql://postgres@127.0.0.1:55432/postgres  <python with psycopg>  test_read_traffic.py
"""
import base64
import hashlib
import json
import os
import re
import sqlite3
import subprocess
import sys
import tempfile
import urllib.parse

HERE = os.path.dirname(os.path.abspath(__file__))
D, H, MIN = 86400000, 3600000, 60000
T0 = 1797402600000                          # Wednesday 16 December 2026, 12:00 in India
FRM, TO = 1796581800000, 1797186600000      # the week before it: Monday 7 December 00:00 to Monday 14 December 00:00
DAYS = ["2026-12-14", "2026-12-15", "2026-12-16"]       # the dates the bus timing measures at T0


# ------------------------------------------------------------------ what the database hands over
class Meter:
    """Rows and bytes that came out of the database, and the lists whose records were among them."""

    def __init__(self):
        self.stores = ()
        self.reset()

    def reset(self):
        self.rows = self.bytes = 0
        self.lists = set()

    def asked(self, sql, params):
        if re.search(r"\bdata\b", re.split(r"\bFROM\b", sql)[0]):
            text = sql + " ".join("'%s'" % p for p in params if isinstance(p, str))
            self.lists |= {s for s in self.stores if "'%s'" % s in text}

    def took(self, sizes):
        sizes = list(sizes)
        self.rows += 1
        self.bytes += sum(sizes)


meter = Meter()


def meter_sqlite():
    def count(row):
        if row is not None:
            meter.took(0 if v is None else len(v.encode()) if isinstance(v, str) else len(str(v)) for v in row)
        return row

    class Cursor(sqlite3.Cursor):
        def fetchone(self):
            return count(super().fetchone())

        def fetchall(self):
            return [count(r) for r in super().fetchall()]

        def __next__(self):
            return count(super().__next__())

    class Connection(sqlite3.Connection):
        def cursor(self, factory=Cursor):
            return super().cursor(factory)

        def execute(self, sql, params=()):
            meter.asked(sql, params)
            return self.cursor().execute(sql, params)

    real = sqlite3.connect
    sqlite3.connect = lambda *a, **k: real(*a, factory=Connection, **k)


def meter_postgres(S):
    execute, begin = S._PgConn.execute, S._PgCursor.__init__

    def counted(self, sql, params=()):
        meter.asked(sql, params)
        return execute(self, sql, params)

    def init(self, cur):
        begin(self, cur)
        res = cur.pgresult
        for r in range(res.ntuples if res is not None else 0):      # all that was sent, whether it is looked at or not
            meter.took(len(res.get_value(r, f) or b"") for f in range(res.nfields))

    S._PgConn.execute, S._PgCursor.__init__ = counted, init


# ------------------------------------------------------------------ Claude, answering every job
NOTE = {"hi": {"good": "अच्छा", "fix": "धीरे", "tip": "ब्रेक"}, "en": {"good": "Good", "fix": "Slower", "tip": "Brake gently"}}
SUMMARY = {"headline": "A quiet week", "hi_headline": "शांत सप्ताह", "sections": [{"title": "Money", "lines": ["none"]}], "actions": []}
DRAFT = {"title": "AC not cooling", "hi": "एसी ठंडा नहीं", "trade": "AC", "priority": "medium", "unsafe": False, "cause": "low gas",
         "checks": ["Gas pressure"], "parts": [], "repeat": False}
PART = {"what": "Worn brake pads", "matches": "yes", "wear": 80, "verdict": "worn", "partNo": None, "reason": "thin", "hi": "घिसा"}


class Claude:
    """`mute`: it answers, but not through the tool, so the job cannot read the answer and has to ask again."""

    def __init__(self, mute=False, batch=None):
        self.sent, self.pictures, self.mute, self.batch = [], [], mute, batch

    def __call__(self, method, path, payload):
        if path.endswith("/results"):
            return json.dumps({"custom_id": "c0", "result": {"type": "succeeded", "message": {"content": [
                {"type": "tool_use", "name": "record_reviews", "input": {"items": [self.review({"i": 0, "comment": "rash"})]}}]}}})
        if path != "/messages":
            return {"processing_status": self.batch, "request_counts": {}}
        tool, content = payload["tools"][0]["name"], payload["messages"][0]["content"]
        text = content if isinstance(content, str) else "\n".join(b.get("text", "") for b in content)
        self.sent.append(text)
        self.pictures += [b["source"]["data"] for b in content if isinstance(b, dict) and b["type"] == "image"]
        if self.mute:
            return {"content": [{"type": "text", "text": "I would rather not"}], "stop_reason": "end_turn"}
        return {"content": [{"type": "tool_use", "name": tool, "input": getattr(self, tool)(text)}]}

    def review(self, r):
        return {"i": r["i"], "faults": ["driver"] if "rash" in r["comment"] else ["bus"], "topics": [], "safety": False,
                "severity": 1, "en": "said", "hi": "कहा"}

    def record_reviews(self, text):
        return {"items": [self.review(r) for r in json.loads(text.split("\n", 1)[1])]}

    def record_matches(self, text):
        return {"items": [{"i": r["i"], "crewId": None, "generic": False, "confidence": "low", "reason": "unsure"}
                          for r in json.loads(text.split("\n", 1)[1])]}

    def record_photos(self, text):
        return {"items": [{"k": k, "verdict": "ok", "reason": "seen", "hi": "देखा"} for k in re.findall(r"^Photo (\w+):", text, re.M)]}

    record_part = staticmethod(lambda text: PART)
    record_draft = staticmethod(lambda text: DRAFT)
    record_note = staticmethod(lambda text: NOTE)
    record_summary = staticmethod(lambda text: SUMMARY)


def photo(n):
    """40,000 letters: a phone's photo, as it was kept inside a record until the photos went to a store of their own."""
    return "data:image/jpeg;base64," + base64.b64encode(b"%06d" % n * 5000).decode()


# ------------------------------------------------------------------ one database, worked through
def child(mode):
    sys.path.insert(0, HERE)
    sys.dont_write_bytecode = True
    if not os.environ.get("DATABASE_URL"):
        meter_sqlite()
    import sync_server as S
    import bustime_store as B
    import coach_ai
    if os.environ.get("DATABASE_URL"):
        meter_postgres(S)
    clock = [T0]
    S.now_ms = lambda: clock[0]
    S.send_push = lambda *a, **k: 0
    # What each job says when there is nothing to do. (12 crew work here; three of them had something last week.)
    JOBS = {
        "gate": (S.gate_ai_tick, "checked", "AI_GATE_DAILY_CALLS", {"ok": True, "checked": 0, "flagged": 0, "pending": 0}),
        "core": (S.core_ai_tick, "checked", "AI_CORE_DAILY_CALLS", {"ok": True, "checked": 0, "flagged": 0, "pending": 0}),
        "reports": (S.report_ai_tick, "drafted", "AI_REPORT_DAILY_CALLS", {"ok": True, "drafted": 0, "unsafe": 0, "pending": 0}),
        "coaching": (S.coach_ai_tick, "drafted", "AI_COACH_DAILY_CALLS",
                     {"ok": True, "week": "2026-12-14", "drafted": 0, "pending": 0, "nothingToSay": 9}),
        "names": (S.names_ai_tick, "asked", "AI_NAMES_DAILY_CALLS",
                  {"ok": True, "asked": 0, "confirmed": 0, "generic": 0, "suggested": 0, "pending": 0}),
        "reviews": (S.review_ai_tick, "classified", "AI_REVIEW_DAILY_CALLS",
                    {"ok": True, "classified": 0, "batch": None, "pending": 0, "done": 30}),
    }
    if mode == "again":                      # another server on the same database: what does each job read there?
        clock[0] = T0 + int(os.environ["LATER"])
        S.db().close()
        for name, (tick, _did, _cap, _idle) in JOBS.items():
            meter.reset()
            code, res = tick(call=Claude())
            print("AGAIN " + json.dumps([name, meter.bytes, res], sort_keys=True))
        return 0

    fails, said = [], []
    short = lambda text: hashlib.sha1(text.encode()).hexdigest()

    def check(name, cond):
        print(("  ok  " if cond else " FAIL ") + name)
        if not cond:
            fails.append(name)

    def put(store, data, text=None, at=None):
        c = S.db()
        rev = S._base_rev(c)
        S._upsert_record(c, store, data["id"], dict(data), at or clock[0], rev)
        if text is not None:                 # a row written by something other than the server's own json.dumps
            c.execute("UPDATE records SET data=? WHERE store=? AND id=?", (text, store, data["id"]))
        c.commit()
        c.close()

    def raw(store):
        c = S.db()
        out = {i: d for i, d in c.execute("SELECT id, data FROM records WHERE store=?", (store,)).fetchall()}
        c.close()
        return out

    def remove(store, rid):
        put(store, {"id": rid, "_deleted": True})

    def run(name, claude=None):
        """(answer, bytes read, lists read) of one run."""
        claude = claude or Claude()
        meter.reset()
        code, res = JOBS[name][0](call=claude)
        assert code == 200, (name, code, res)
        said.append([name, res, claude.sent, [short(b) for b in claude.pictures]])
        return res, meter.bytes, set(meter.lists)

    def settle(name):
        for _ in range(12):
            res = run(name)[0]
            if not res[JOBS[name][1]] and not res["pending"]:
                return res
        raise AssertionError("%s never settled: %r" % (name, res))

    # ---- the fleet
    for n in range(1, 5):
        put("buses", {"id": "b%d" % n, "regNo": "RJ14PB120%d" % n, "docs": [{"type": "Permit", "expiry": T0 + 90 * D}]})
    crew = ["d-%02d" % n for n in range(1, 10)] + ["c-01", "c-02", "c-03"]
    for n, cid in enumerate(crew):
        put("drivers", {"id": cid, "name": "Crew %02d" % n, "userId": "u-" + cid, "phone": "90000 000%02d" % n, "status": "active",
                        "busId": "b%d" % (int(cid[2:]) % 4 + 1), "photo": photo(n), "docs": [{"type": "Licence", "photo": photo(100 + n)}],
                        **({"crewRole": "conductor"} if cid[0] == "c" else {})})
    put("drivers", {"id": "d-90", "name": "Left", "userId": "u-d-90", "phone": "9000000090", "busId": "b1", "status": "left", "photo": photo(90)})
    put("drivers", {"id": "d-91", "name": "Crew 08 before", "userId": "u-d-09", "status": "left", "photo": photo(91)})     # taken back on
    for cid, role, bus in (("d-01", "driver", "b1"), ("d-03", "driver", "b3"), ("d-04", "driver", "b4"), ("c-01", "conductor", "b1")):
        put("dutylog", {"id": "dl-" + cid, "at": FRM - 60 * D, "crewId": cid, "role": role, "busId": bus})
    put("rbservices", {"id": "501", "routeIds": ["9001"], "startTime": "21:00", "origin": "Jaipur", "dest": "Indore"})
    put("rbservices", {"id": "502", "routeIds": ["9002"], "startTime": "20:00", "origin": "Jaipur", "dest": "Delhi"})
    for n in range(60):                      # two services a night for 60 nights, as redBus's assignment list has them
        day = S.CT_day(T0 - n * D)
        for sid, bus, name in (("501", "RJ14PB1201", "Kesar Dvr"), ("502", "RJ14PB1202", "Jitu Ji")):
            put("rbassign", {"id": "as-%s-%s" % (sid, day), "serviceId": sid, "date": day, "obs": [
                {"at": T0 - n * D, "vehicleNo": bus, "driver1": name, "driver2": "", "cro": "", "seen": "x" * 200}]})
    put("rbalias", {"id": "al-RJ14PB1203-some_one", "name": "Some One", "regNo": "RJ14PB1203", "role": "driver", "status": "unsure"})
    put("itslookup", {"id": "it-5599", "pnr": "5599", "found": False})
    put("aimeta", {"id": "rv-batch", "batchId": None})
    for n in range(30):
        put("rbreviews", {"id": "rv-%02d" % n, "pnr": "55%02d" % n, "routeId": "9001", "stars": 1 + n % 5, "tags": [], "source": "Jaipur",
                          "dest": "Indore", "comment": ("rash driving " if n % 2 else "AC was weak ") * 20,
                          "boardAt": "%s 22:00:00" % S.CT_day(T0 - 2 * n * D)})
    put("gatechecks", {"id": "gc-1", "serviceId": "501", "startedAt": FRM + 2 * D + 20 * H, "busId": "b1", "regNo": "RJ14PB1201",
                       "driverId": "d-01", "status": "released", "items": {"ac": {"ok": True, "photo": photo(200)}}})
    put("incidents", {"id": "in-1", "driverId": "d-02", "type": "scrape", "at": FRM + D})
    for n in range(12):
        put("jobcards", {"id": "j-%02d" % n, "busId": "b%d" % (n % 4 + 1), "problem": "Card %d" % n, "status": "verified",
                         "createdAt": T0 - (5 + n) * D, "partsUsed": [{"partId": "p-1", "cost": 100 + n}], "coreReturns": [],
                         "photos": [photo(300 + n), photo(320 + n)]})
    put("jobcards", {"id": "j-old", "busId": "b1", "problem": "Pads", "status": "verified", "createdAt": T0 - 80 * D, "coreReturns": [
        {"id": "cr-old", "partId": "p-1", "photo": photo(400), "condition": "worn", "at": T0 - 80 * D, "by": "u-m1"}]})
    for n in range(1, 40):
        put("parts", {"id": "p-%d" % n, "name": "Part %d" % n, "qty": n, "notes": "x" * 500})
    put("driverreports", {"id": "dr-1", "busId": "b2", "status": "open", "category": "AC", "problem": "AC band", "at": T0 - 20 * D})
    put("fuel", {"id": "f-1", "busId": "b1", "litres": 100, "at": T0 - D})
    for n in range(3000):                    # 30 a day for 100 days: 210 of them in the week
        at = T0 - n * 48 * MIN
        put("gpsevents", {"id": "ev-%04d" % n, "reg": "RJ14PB120%d" % (n % 2 + 1), "type": "overspeed", "value": 92.5,
                          "lat": 26.9124, "lng": 75.7873, "at": at}, at=at + 2000)
    for n in range(40):                      # notes of earlier weeks, a quarter of them approved
        put("coachai", {"id": "co-2026-11-%02d-d-%02d" % (2 + n % 4 * 7, n), "crewId": "d-01", "week": "2026-11-%02d" % (2 + n % 4 * 7), "hi": NOTE["hi"],
                        "en": NOTE["en"], "status": "draft" if n % 4 else "approved", "decidedAt": T0 - 30 * D + n, "facts": {"x": "x" * 1500}})
    c = S.db()
    for uid, role in (("u-d-09", "driver"), ("u-d-90", "driver"), ("u-c-01", "conductor"), ("u-own", "owner")):
        c.execute("INSERT INTO users(id,name,role) VALUES(?,?,?)", (uid, uid, role))
    c.commit()
    c.close()
    meter.stores = {"buses", "drivers", "dutylog", "rbservices", "rbassign", "rbalias", "rbaliasai", "itslookup", "aimeta", "rbreviews", "rbreviewai",
                    "gatechecks", "gateai", "incidents", "jobcards", "coreai", "parts", "driverreports", "reportai", "fuel", "gpsevents", "coachai",
                    "digest", "purchases", "vendors", "challans", "meta"}
    pictures = {st: raw(st) for st in ("drivers", "jobcards")}
    assert coach_ai.week_of(T0) == ("2026-12-14", FRM, TO)

    print("Nothing has changed")
    for name in JOBS:
        idle = settle(name)
        claude = Claude()
        res, size, lists = run(name, claude)
        check("%s: the same answer as when it looked" % name, res == idle == JOBS[name][3])
        check("%s: %s bytes read, under 3,000, and no list" % (name, format(size, ",")), size < 3000 and not lists and not claude.sent)
    S.digest_tick(call=Claude())
    meter.reset()
    res = S.digest_tick(call=Claude())[1]
    check("digest: the week's summary is already written", res == {"ok": True, "week": "2026-12-14", "written": False, "why": "already written"})
    check("digest: %s bytes read, under 3,000" % format(meter.bytes, ","), meter.bytes < 3000)
    marks = [r[0] + r[1] for r in c_rows(S, "SELECT k, v FROM sys WHERE k LIKE ?", ("idle:%",))]
    check("what is remembered of a run names nobody", len(marks) == 6 and not re.search(r"Crew \d|u-d-|d-0\d|90000|RJ14", " ".join(marks)))

    print("Every list a job depends on makes it look again when it changes")
    NEEDS = {
        "gate": "gatechecks gateai",
        "core": "jobcards coreai",
        "reports": "driverreports reportai",
        "coaching": "rbreviews rbservices gatechecks rbassign buses dutylog itslookup rbalias rbreviewai "       # whose review it was
                    "drivers coachai incidents driverreports gpsevents",
        "names": "rbassign rbalias rbaliasai drivers buses dutylog",
        "reviews": "rbreviews rbreviewai aimeta",
    }
    for name in JOBS:
        for st in NEEDS[name].split():
            run(name)
            # One record as it stands, written once more: nothing but its rev says that it changed.
            rid = "ev-0100" if st == "gpsevents" else min(raw(st), default="x")
            rec = json.loads(raw(st).get(rid, '{"id": "x"}'))
            put(st, rec, at=rec["at"] + 2000 if st == "gpsevents" else None)
            res, _size, lists = run(name)
            check("%s: a change in %s is looked at, once" % (name, st), lists and res == JOBS[name][3] and not run(name)[2])
    run("coaching")
    put("gpsevents", {"id": "ev-new", "reg": "RJ14PB1201", "type": "night", "value": 40.0, "lat": 1.0, "lng": 2.0, "at": T0})
    check("coaching: today's GPS events are not last week's, and do not make it look", not run("coaching")[2])

    print("What a job does look at, it reads without the photos and the years behind it")
    for name, most in (("core", 80000), ("reports", 3000), ("coaching", 180000), ("names", 80000), ("reviews", 60000)):
        c_exec(S, "DELETE FROM sys WHERE k LIKE ?", ("idle:%",))
        S._CREW_RV_MEMO["key"] = None
        size = run(name)[1]
        check("%s: %s bytes in a whole look, under %s" % (name, format(size, ","), format(most, ",")), size < most)

    print("New work is found, though it lands while the job is reading its lists, and asked again until it is answered")
    news = {
        "gate": ("gatechecks", {"id": "gc-new", "status": "awaiting", "startedAt": T0 - H, "busId": "b2",
                                "items": {"cabin": {"ok": True, "photo": photo(200)}}}),
        "core": ("jobcards", {"id": "j-new", "busId": "b2", "status": "open", "createdAt": T0 - H, "coreReturns": [
            {"id": "cr-new", "partId": "p-1", "photo": photo(400), "condition": "worn", "at": T0 - H, "by": "u-m2"}]}),
        "reports": ("driverreports", {"id": "dr-new", "busId": "b1", "status": "open", "category": "AC", "problem": "AC band", "at": T0 - H,
                                      "photo": photo(500)}),
        "coaching": ("incidents", {"id": "in-new", "driverId": "d-05", "type": "scrape", "at": FRM + 3 * D}),
        "names": ("rbassign", {"id": "as-503-2026-12-15", "serviceId": "503", "date": "2026-12-15", "obs": [
            {"at": T0 - D, "vehicleNo": "RJ14PB1204", "driver1": "Navin Dvr", "driver2": "", "cro": ""}]}),
        "reviews": ("rbreviews", {"id": "rv-new", "pnr": "5588", "routeId": "9001", "stars": 1, "comment": "rash", "tags": [],
                                  "boardAt": "2026-12-15 22:00:00"}),
    }
    real = S._store_rows

    def landing(store, rec):
        """Another server writes `rec` just after this one has read that list."""
        def read(c, which, *a, **k):
            rows = real(c, which, *a, **k)
            if which == store:
                S._store_rows = real
                put(store, rec)
            return rows
        S._store_rows = read

    sizes, asked = {}, {}
    for name, (tick, did, cap, _idle) in JOBS.items():
        idle = settle(name)
        c_exec(S, "DELETE FROM sys WHERE k=?", ("idle:" + name,))
        landing(*news[name])
        check("%s: this run could not see it" % name, run(name)[0] == idle and S._store_rows is real)
        most = getattr(S, cap)
        setattr(S, cap, 0)
        res = run(name)[0]
        setattr(S, cap, most)
        check("%s: the next one does; the day's calls are used up, and it says so" % name, res.get("limited") is True and res[did] == 0)
        check("%s: an answer it cannot read counts for nothing" % name, run(name, Claude(mute=True))[0][did] == 0)
        asked[name] = claude = Claude()
        res, sizes[name], _lists = run(name, claude)
        check("%s: ...and it asks again, with nothing changed" % name, res[did] == 1 and len(claude.sent) == 1)
        settle(name)
    check("a gate check, a returned part and a report are shown to Claude with their photos",
          {n: c.pictures for n, c in asked.items() if c.pictures} == {n: [photo(k).split(",")[1]] for n, k in (("gate", 200), ("core", 400), ("reports", 500))})
    check("a report is drafted from the repairs of its bus, their photos left where they are (%s bytes, under 100,000)" % format(sizes["reports"], ","),
          sizes["reports"] < 100000 and re.findall(r"days ago: (.*)", asked["reports"].sent[0])
          == ["Card 0 (verified)", "Card 4 (verified)", "Card 8 (verified)", "Pads (verified)"])
    check("a photo already used on an older card is still found out",
          json.loads(raw("coreai")["ca-cr-new"])["dupOf"] == "cr-old" and json.loads(raw("gateai")["ga-gc-new"])["dup"]["cabin"]["sameAsCheck"] == "gc-1")

    print("Reviews: a batch and a pause end by themselves, with no list changed")
    put("aimeta", {"id": "rv-batch", "batchId": "msgbatch_9", "model": "m", "chunks": {"c0": ["rv-01"]}, "hashes": {}})
    check("the open batch is asked about", run("reviews", Claude(batch="in_progress"))[0]["batch"]["status"] == "in_progress")
    check("...every time, and collected once it has ended", run("reviews", Claude(batch="ended"))[0]["batch"].get("ok") == 1)
    put("aimeta", {"id": "rv-batch", "batchId": None, "pauseUntil": T0 + 6 * H, "lastError": "bad tool"})
    check("paused", run("reviews")[0].get("paused") is True and run("reviews")[0].get("paused") is True)
    clock[0] = T0 + 6 * H + 1
    check("...and no longer, once its time is up", "paused" not in run("reviews")[0])
    clock[0] = T0
    put("aimeta", {"id": "rv-batch", "batchId": None})

    print("Which GPS events are last week's")
    gps = lambda i, at, **k: dict({"id": "ev-" + i, "reg": "RJ14PB1204", "type": "overspeed", "value": 90.0, "lat": 1.0, "lng": 2.0, "at": at}, **k)
    for i, at in (("first", FRM), ("last", TO - 1), ("before", FRM - 1), ("after", TO)):
        put("gpsevents", gps(i, at), at=at + 2000)
    put("gpsevents", gps("ahead", FRM + H), at=FRM - 30 * D)                               # from a tracker whose clock runs ahead
    put("gpsevents", gps("late", FRM + D, type="harshbrake"), at=T0)                       # sent days later
    for i, at in (("tight", FRM + D), ("tight-old", FRM - D)):                              # not as the server spaces it
        put("gpsevents", gps(i, at), text=json.dumps(gps(i, at, type="idle"), separators=(",", ":")), at=FRM + D)
    put("gpsevents", gps("nan", FRM + D), text=json.dumps(gps("nan", FRM + D, type="night", value=float("nan"))), at=FRM + D)
    put("gpsevents", gps("notime", None), at=FRM + D)
    claude = Claude()
    res = run("coaching", claude)[0]
    check("the first and the last moment count, the ones beside them do not; early, late, oddly written and NaN ones do",
          res["drafted"] == 1 and "while they were driving: " in claude.sent[0]
          and json.loads(raw("coachai")["co-2026-12-14-d-04"])["facts"]["gps"] == {"overspeed": 3, "harshbrake": 1, "idle": 1, "night": 1})
    settle("coaching")

    print("Time, and a new version of the server")
    clock[0] = T0 + 9 * D                    # a container whose clock is wrong finds nothing to do, too
    settle("gate")
    clock[0] = T0
    check("a note from a clock that runs ahead is not believed", run("gate")[2])
    got = []
    for note in ("not json", "[]", "null", "{}", '{"key": 1, "at": 1}'):
        c_exec(S, "UPDATE sys SET v=? WHERE k=?", (note, "idle:gate"))
        try:
            got.append((bool(run("gate")[2]), bool(run("gate")[2])))
        except Exception as e:
            got.append(type(e).__name__)
    check("a note that cannot be read is no note: the job looks for itself, and leaves a good one", got == [(True, False)] * 5)
    for name in JOBS:
        settle(name)
    clock[0] = T0 + 23 * H
    check("nothing is read again within the day", not any(run(name)[2] for name in JOBS))
    clock[0] = T0 + 24 * H + MIN
    check("a day later every job looks for itself once more", all(run(name)[2] for name in JOBS))
    same = again(dict(os.environ), 25 * H)
    check("another server of this deployment knows it too (%s bytes at most)" % format(max(b for _n, b, _r in same), ","),
          len(same) == 6 and all(b < 3000 for _n, b, _r in same) and {n: r for n, _b, r in same} == {n: run(n)[0] for n in JOBS})
    clock[0] = T0 + 25 * H
    new = {n: b for n, b, _r in again(dict(os.environ, VERCEL_DEPLOYMENT_ID="dpl_two"), 25 * H)}
    check("a new deployment looks for itself", len(new) == 6 and new["coaching"] > 50000 and new["names"] > 20000 and new["core"] > 40000)
    env = {k: v for k, v in os.environ.items() if k != "VERCEL_DEPLOYMENT_ID"}
    again(env, 25 * H)
    own = {n: b for n, b, _r in again(env, 25 * H)}
    check("so does a server started again anywhere else", own["coaching"] > 50000 and own["names"] > 20000 and own["core"] > 40000)
    clock[0] = TO + 21 * D - 10 * MIN        # a Sunday night, after a week of which nothing is recorded, not even GPS
    settle("coaching")
    check("on Sunday night there is nothing more to say", not run("coaching")[2])
    clock[0] = TO + 21 * D + 10 * MIN        # Monday, and another such week
    res, _size, lists = run("coaching")
    check("a new week is looked at at once, with nothing changed", lists and res["week"] == "2027-01-04")
    clock[0] = T0

    print("A database that takes no writes")
    idle, writable = {name: settle(name) for name in JOBS}, S.db

    def read_only():
        c = writable()
        c.execute("SET TRANSACTION READ ONLY" if os.environ.get("DATABASE_URL") else "PRAGMA query_only=ON")
        return c
    c_exec(S, "DELETE FROM sys WHERE k LIKE ?", ("idle:%",))
    S.db = read_only
    got = {name: [run(name) for _ in range(2)] for name in JOBS}
    S.db = writable
    check("every job answers as before, and looks again the next time", all(r[0] == idle[name] and r[2] for name in JOBS for r in got[name]))
    check("...and is over it as soon as writes are taken again", all(run(name)[2] and not run(name)[2] for name in JOBS))

    print("The routes other programs ask, and a server starting")
    meter.reset()
    got = S.agent_crew()["crew"]
    check("/agent/crew: everybody at work and nobody else", [p["id"] for p in got] == ["d-%02d" % n for n in range(1, 10)] + ["c-01", "c-02", "c-03"]
          and got[1] == {"id": "d-02", "name": "Crew 01", "role": "driver", "phone": "90000 00001", "busReg": "RJ14PB1203"})
    check("/agent/crew: %s bytes, under 10,000: no photo" % format(meter.bytes, ","), meter.bytes < 10000)
    meter.reset()
    got = S.agent_coaching(0)["notes"]
    check("/agent/coaching: the ten approved notes, in %s bytes, under 25,000" % format(meter.bytes, ","), len(got) == 10 and meter.bytes < 25000)
    meter.reset()
    S.rebuild_disabled_logins()
    off = {r[0] for r in c_rows(S, "SELECT id FROM disabledlogins")}
    check("a start switches off who left, not who came back", off == {"u-d-90"})
    check("a start: %s bytes, under 10,000: no photo" % format(meter.bytes, ","), meter.bytes < 10000)
    meter.reset()
    S.advise({"id": "u-own", "role": "owner"}, "How are we doing?", "", call=lambda m, p, b: {"content": [{"type": "text", "text": "Fine"}]})
    check("a question to the advisor: %s bytes, under 400,000: no photo of the crew or a job" % format(meter.bytes, ","), meter.bytes < 400000)

    print("Finding one person")
    odd = 'u-"\u0915\\x'
    put("drivers", {"id": "d-odd", "name": "Odd", "userId": odd, "busId": "b2", "status": "active", "phone": "+91 90000-00077"})
    c = S.db()
    meter.reset()
    me = S._crew_record_for(c, "u-d-09")
    check("a login's own record, whole, not the one it left (%s bytes, under 170,000)" % format(meter.bytes, ","),
          me["id"] == "d-09" and me["photo"] == photo(8) and meter.bytes < 170000)
    check("a login with a strange id is found too", S._crew_record_for(c, odd)["id"] == "d-odd" and S._crew_record_for(c, "u-nobody") is None)
    meter.reset()
    check("another live record of a login", S._other_live_crew(c, "u-d-09", "d-91") is True and S._other_live_crew(c, "u-d-09", "d-09") is False
          and S._other_live_crew(c, odd, "d-01") is True)
    check("...out of that login's records alone (%s bytes, under 170,000)" % format(meter.bytes, ","), meter.bytes < 170000)
    meter.reset()
    check("a phone number, however it was typed", S._crew_by_phone(c, "9000000077")["id"] == "d-odd" and S._crew_by_phone(c, "9000000099") is None)
    c.close()
    check("the bus of a phone number, and none for who left", S.bus_by_phone("+91 9000000077")["id"] == "b2" and S.bus_by_phone("9000000090") is None)
    check("...in %s bytes, under 40,000: no photo" % format(meter.bytes, ","), meter.bytes < 40000)

    print("Bus timing")
    c = S.db()
    B.import_schedule(c, [{"service_id": "P1", "route": "Jaipur → Indore", "seq": k, "stop": "stop %d" % k, "lat": 26.0 + k, "lng": 75.0,
                           "time": "%02d:00" % (21 + k), "day": 0, "kind": "boarding"} for k in range(3)],
                      meta={"P1": {"origin": "Jaipur", "dest": "Indore", "start": "21:00"}})
    B.set_service_map(c, "501", "P1", confirmed=True)
    c.close()
    meter.reset()
    code, res = S.bus_tick()
    size = meter.bytes
    named = c_rows(S, "SELECT date, service_id, reg, source FROM bt_assignments ORDER BY date")
    check("the bus redBus named, for today and the two days before", code == 200 and [tuple(r) for r in named] == [(d, "P1", "RJ14PB1201", "redbus") for d in DAYS])
    check("...from the lines of those three days, not of all sixty (%s bytes, under 10,000)" % format(size, ","), size < 10000)

    print("The photos themselves")
    now = {st: raw(st) for st in pictures}
    check("no job wrote a record back without them", all(now[st][i] == t for st in pictures for i, t in pictures[st].items()))
    check("...and there are as many as were taken: 26 of the crew, 26 on job cards",
          [sum(t.count("data:image/jpeg;base64,") for t in now[st].values()) for st in ("drivers", "jobcards")] == [26, 26])
    said += [["what is stored", st, i, short(t)] for st in sorted(meter.stores) for i, t in sorted(raw(st).items())]
    print("ANSWERS " + json.dumps(said))
    print("%d FAILED" % len(fails) if fails else "all ok")
    return 1 if fails else 0


def c_rows(S, sql, params=()):
    c = S.db()
    out = c.execute(sql, params).fetchall()
    c.close()
    return out


def c_exec(S, sql, params=()):
    c = S.db()
    c.execute(sql, params)
    c.commit()
    c.close()


def again(env, later):
    """[(job, bytes, answer)] of one round by another server on this database."""
    p = subprocess.run([sys.executable, "-W", "ignore", os.path.abspath(__file__), "again"], env=dict(env, LATER=str(later)),
                       capture_output=True, text=True, timeout=120)
    got = [json.loads(ln[6:]) for ln in p.stdout.splitlines() if ln.startswith("AGAIN ")]
    if len(got) != 6:
        print(p.stdout[-1500:] + p.stderr[-3000:])
    return got


# ------------------------------------------------------------------ on SQLite, and on Postgres if there is one
def work_through(url=None):
    print("---- %s" % ("Postgres" if url else "SQLite"), flush=True)
    env = {k: v for k, v in os.environ.items() if k not in ("DATABASE_URL", "TURSO_URL", "TURSO_DATABASE_URL", "BUS_REPORT_TO", "ENABLE_DEMO_SEED")}
    env["VERCEL_DEPLOYMENT_ID"] = "dpl_one"
    with tempfile.TemporaryDirectory() as tmp:
        env["DB_PATH"] = os.path.join(tmp, "traffic.db")
        if url:
            env["DATABASE_URL"] = url
        p = subprocess.run([sys.executable, "-W", "ignore", os.path.abspath(__file__), "fleet"], env=env, cwd=tmp,
                           stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, timeout=280)
    lines = p.stdout.splitlines()
    print("\n".join(ln for ln in lines if not ln.startswith("ANSWERS ")))
    got = next((json.loads(ln[8:]) for ln in lines if ln.startswith("ANSWERS ")), None)
    return p.returncode == 0 and got is not None, got


def main():
    ok, lite = work_through()
    admin_url, why = os.environ.get("GS_TEST_PG", "").strip(), None
    try:
        import psycopg
    except ImportError:
        psycopg, why = None, "psycopg is not installed for %s" % sys.executable
    u = urllib.parse.urlparse(admin_url)
    if not admin_url:
        why = "GS_TEST_PG is not set (a scratch Postgres this test may create and drop a database on)"
    elif u.hostname not in ("127.0.0.1", "localhost", "::1"):
        why = "GS_TEST_PG points at %r; this test drops a database, so it only runs on this machine" % u.hostname
    if why:
        print("=" * 78 + "\nPostgres DID NOT RUN: %s\n" % why + "=" * 78)
    else:
        name = "gs_test_traffic_%d" % os.getpid()
        admin = psycopg.connect(admin_url, autocommit=True, connect_timeout=5)
        admin.execute('DROP DATABASE IF EXISTS "%s" WITH (FORCE)' % name)
        admin.execute('CREATE DATABASE "%s"' % name)
        try:
            pg_ok, pg = work_through(urllib.parse.urlunparse(u._replace(path="/" + name)))
        finally:
            admin.execute('DROP DATABASE IF EXISTS "%s" WITH (FORCE)' % name)
        same = pg == lite
        print(("  ok  " if same else " FAIL ") + "both databases gave the same answers, asked Claude the same and hold the same records")
        if not same:
            print("\n".join("        %.700s" % json.dumps(x) for x in next(((a, b) for a, b in zip(lite or [], pg or []) if a != b), ("one of them stopped",))))
        ok = ok and pg_ok and same
    print("\nall passed" if ok else "\nFAILED")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(child(sys.argv[1]) if len(sys.argv) > 1 else main())
