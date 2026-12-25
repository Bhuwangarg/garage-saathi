#!/usr/bin/env python3
"""A bus that waits or is held at the gate, or is not safe to drive, tells the people who decide: once, and nobody else.

docs/v2/plan/saathi-next-follow-up-ui.md section 5. The sender is a stand-in for the push library: nothing leaves this
machine, and every address in here is made up.

What must hold (each was broken once, alone, and seen red):
  - a phone is switched on by the owner or a supervisor signed in on it, for that login, in its language; and off again by
    the same login alone. An odd request is refused and never answered with an error of the server's;
  - each of the four events gives one alert to each phone it is for, with the bus and nobody's name in it; the save sent
    again gives none, and what this server used to send besides (the Monday summary, night movement) is no longer sent;
  - a supervisor gets it while they are checked in, a night shift past midnight included; nobody hears of their own act;
  - a new PIN, a login turned off or taken away and a changed role end it, and the phone's row goes;
  - the save that caused it is stored and answered whatever the sending does, and waits for it five seconds at the most.

    /usr/bin/python3 test_alerts.py
"""
import json
import os
import secrets
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer

os.environ["DB_PATH"] = tempfile.mktemp(suffix=".db")
for _k in ("DATABASE_URL", "TURSO_URL", "TURSO_DATABASE_URL", "ENABLE_DEMO_SEED", "ALLOWED_ORIGIN", "http_proxy", "HTTP_PROXY",
           "VAPID_PRIVATE_KEY", "NEXT_AT_ROOT"):
    os.environ.pop(_k, None)
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import sync_server as S  # noqa: E402

FAILS = []
HOUR, MIN = 3600000, 60000
NOON = 1797402600000                    # Wednesday 16 December 2026, 12:00 in India
CLOCK = [NOON]
S.now_ms = lambda: CLOCK[0]


def check(label, cond, detail=""):
    print("  %s  %s" % ("ok " if cond else "FAIL", label))
    if not cond:
        if detail != "":
            print("        " + str(detail)[:900])
        FAILS.append(label)


# ------------------------------------------------------------------ the stand-in for the push library
SENT, HOW = [], {}                      # (who's phone, message, how it was sent); an address -> what the service does


class Gone(Exception):
    def __init__(self, code):
        Exception.__init__(self, "Push failed: %d" % code)
        self.response = type("R", (), {"status_code": code})()


def stand_in(subscription_info=None, data=None, vapid_private_key=None, vapid_claims=None, timeout=None, **kw):
    ep = subscription_info["endpoint"]
    how = HOW.get(ep)
    if callable(how):
        how()
    SENT.append((ep.rsplit("/", 1)[1], json.loads(data), dict(kw, timeout=timeout)))
    if isinstance(how, int):
        raise Gone(how)


S._WEBPUSH, S.webpush, S._vapid_pem_path = True, stand_in, lambda: "no key"
FCM = "https://fcm.googleapis.com/fcm/send/"


def sent():
    """What went out since the last look: {phone: message}; a phone told twice fails here."""
    out = dict((p, m) for p, m, _ in SENT)
    check("(each phone once)", len(out) == len(SENT), [p for p, _, _ in SENT]) if len(out) != len(SENT) else None
    del SENT[:]
    return out


# ------------------------------------------------------------------ the people and the server
srv = ThreadingHTTPServer(("127.0.0.1", 0), S.Handler)
srv.daemon_threads = True
threading.Thread(target=srv.serve_forever, daemon=True).start()
S.db().close()
S.bootstrap()
TOKENS, WHO = {}, {}


def db(sql, *args):
    c = S.db()
    try:
        cur = c.execute(sql, args)
        rows = cur.fetchall() if sql.lstrip().startswith("SELECT") else None
        c.commit()
        return rows
    finally:
        c.close()


def login(uid, role):
    salt = secrets.token_hex(8)
    db("INSERT INTO users(id,name,role,salt,pin_hash) VALUES(?,?,?,?,?)", uid, "Person " + uid, role, salt, "x")
    TOKENS[uid], WHO[uid] = S._make_token(uid, salt), {"id": uid, "role": role, "name": "Person " + uid}


for uid, role in (("own", "owner"), ("own2", "owner"), ("s-in", "supervisor"), ("s-out", "supervisor"), ("s-long", "supervisor"),
                  ("s-night", "supervisor"), ("s-never", "supervisor"), ("drv", "driver"), ("st", "store"), ("off", "office"),
                  ("cm", "crewmanager"), ("mech", "mechanic"), ("cond", "conductor")):
    login(uid, role)


def http(path, body=None, who=None):
    req = urllib.request.Request("http://127.0.0.1:%d%s" % (srv.server_address[1], path), data=None if body is None else json.dumps(body).encode())
    if who:
        req.add_header("Authorization", "Bearer " + TOKENS[who])
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            return r.status, json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"{}")


def sub(name, **kw):
    return dict({"endpoint": FCM + name, "expirationTime": None, "keys": {"p256dh": "BPhone" + name, "auth": "secret"}}, **kw)


def rows():
    return {r[0].rsplit("/", 1)[1]: r[1:] for r in db("SELECT endpoint,uid,lang,sub FROM alertsubs")}


_last, _wire = [0], [None]


def push(who, store, rec):
    _last[0] = max(_last[0] + 7, S.now_ms())
    _wire[0] = (who, json.dumps([{"store": store, "id": rec["id"], "data": dict(rec, updatedAt=_last[0]), "updatedAt": _last[0]}]))
    return S.push(json.loads(_wire[0][1]), WHO[who])


def again():
    """The bytes of the last save once more, a while later: its answer never came."""
    CLOCK[0] += 20000
    return S.push(json.loads(_wire[0][1]), WHO[_wire[0][0]])


def landed(r):
    return r["applied"] == 1 and not r["refused"]


def rec(store, rid):
    got = db("SELECT data FROM records WHERE store=? AND id=?", store, rid)
    return json.loads(got[0][0]) if got else {}


print("Switching a phone on and off")
for who in ("drv", "st", "off", "cm", "mech", "cond"):
    st, r = http("/push/subscribe", {"subscription": sub("p-" + who), "lang": "en"}, who)
    check("%s: refused in words" % WHO[who]["role"], (st, r) == (403, {"ok": False, "error": "alerts are for the owner and the supervisors"}), (st, r))
check("nobody signed in: 401", http("/push/subscribe", {"subscription": sub("p-x")})[0] == 401
      and http("/push/unsubscribe", {"endpoint": FCM + "p-x"})[0] == 401, "")
check("none of them has a row", rows() == {}, rows())
bad = [None, {}, [], 5, "x", {"endpoint": 5}, {"endpoint": FCM + "a"}, {"endpoint": FCM + "a", "keys": []}, {"endpoint": FCM + "a", "keys": {"p256dh": "x"}},
       sub("a", endpoint="http://127.0.0.1:9/probe"), sub("a", endpoint="https://169.254.169.254/latest"), sub("a", endpoint="https://fcm.googleapis.com:99999/a"),
       sub("a", endpoint=FCM + "a\x00b"), sub("a", endpoint=FCM + "\ud83d"), sub("a", endpoint=FCM + "a" * 5000), sub("a", endpoint="https://[::1"),
       sub("a", keys={"p256dh": "\x00", "auth": "y"}), sub("a", keys={"p256dh": 5, "auth": "y"})]
got = [http("/push/subscribe", {"subscription": b, "lang": "en"}, "own")[0] for b in bad]
check("no address, one of ours, or one no database keeps: 400, each of them", set(got) == {400} and rows() == {}, list(zip(got, bad)))
check("the owner, in Hindi", http("/push/subscribe", {"subscription": sub("own-1"), "lang": "hi"}, "own") == (200, {"ok": True})
      and rows()["own-1"][:2] == ("own", "hi"), rows())
http("/push/subscribe", {"subscription": sub("own-1"), "lang": "hi"}, "own")
check("...sent twice, it is the same row", list(rows()) == ["own-1"], rows())
check("...and nothing of it is kept but the address and its keys", json.loads(rows()["own-1"][2]) == {k: sub("own-1")[k] for k in ("endpoint", "keys")}, rows())
check("the app at the root sends a role and no language: taken, for the login that is signed in, in English",
      http("/push/subscribe", {"subscription": sub("own2-1"), "role": "driver"}, "own2")[0] == 200 and rows()["own2-1"][:2] == ("own2", "en"), rows())
for lang in ("fr", 5, None, ["hi"]):
    http("/push/subscribe", {"subscription": sub("own2-1"), "lang": lang}, "own2")
    check("a language there is none of (%r) is English" % (lang,), rows()["own2-1"][1] == "en", rows())
for who in ("s-in", "s-out", "s-long", "s-night", "s-never"):
    http("/push/subscribe", {"subscription": sub(who), "lang": "en"}, who)
http("/push/subscribe", {"subscription": sub("shared"), "lang": "en"}, "own2")
http("/push/subscribe", {"subscription": sub("shared"), "lang": "hi"}, "own")
check("another person switches it on on the same phone: it is theirs", rows()["shared"][:2] == ("own", "hi"), rows())
check("somebody else's phone is not switched off, and is not said to be there", http("/push/unsubscribe", {"endpoint": FCM + "shared"}, "own2") == (200, {"ok": True})
      and "shared" in rows(), rows())
check("one's own is", http("/push/unsubscribe", {"endpoint": FCM + "shared"}, "own") == (200, {"ok": True}) and "shared" not in rows(), rows())
got = [http("/push/unsubscribe", {"endpoint": e}, "own") for e in (FCM + "shared", "x", "", None, 5, [], "\x00", "\ud83d")]
check("one that is not there, or none at all: done", set(st for st, _ in got) == {200} and len(rows()) == 7, got)
st, key = http("/push/vapid")
check("the key a browser needs, and whether this server can send, as the new app asks it", st == 200 and key["enabled"] is True and key["publicKey"]
      and http("/v2/data/push/vapid", who="own") == (200, key), (st, key))

print("\nWho is on shift, at two in the morning")
CLOCK[0] = NOON
push("s-long", "attendance", {"id": "a-1", "type": "in", "at": CLOCK[0]})
CLOCK[0] = NOON + 9 * HOUR
push("s-out", "attendance", {"id": "a-2", "type": "in", "at": CLOCK[0]})
CLOCK[0] = NOON + 10 * HOUR
push("s-night", "attendance", {"id": "a-3", "type": "in", "at": CLOCK[0]})
CLOCK[0] = NOON + 13 * HOUR
push("s-in", "attendance", {"id": "a-4", "type": "out", "at": CLOCK[0] - 20 * MIN, "selfie": "data:image/jpeg;base64," + "A" * 4000})
push("s-in", "attendance", {"id": "a-5", "type": "in", "at": CLOCK[0]})
CLOCK[0] = NOON + 13 * HOUR + 30 * MIN
push("s-out", "attendance", {"id": "a-6", "type": "out", "at": CLOCK[0]})
CLOCK[0] = NOON + 14 * HOUR
S.push([{"store": "buses", "id": "b-1", "data": {"id": "b-1", "regNo": "XX00 TT 0001", "docs": []}, "updatedAt": S.now_ms()},
        {"store": "drivers", "id": "d-1", "data": {"id": "d-1", "name": "Named Driver", "userId": "drv", "busId": "b-1"}, "updatedAt": S.now_ms()}], WHO["own"])
ALL = {"own-1", "own2-1", "s-in", "s-night"}


def shift():
    c = S.db()
    try:
        return sorted(w for w in WHO if w.startswith("s-") and S._on_shift(c, w))
    finally:
        c.close()


check("in since ten in the evening and in again at one: on shift. Out, in for fourteen hours... and never in: not", shift() == ["s-in", "s-long", "s-night"], shift())
CLOCK[0] += 2 * HOUR + MIN
check("...in since yesterday noon, sixteen hours and a minute ago: forgot to check out", shift() == ["s-in", "s-night"], shift())
gone = rec("attendance", "a-5")
push("own", "attendance", dict(gone, _deleted=True))
check("a check-in that was taken away is none", shift() == ["s-night"], shift())
push("own", "attendance", dict(gone, _deleted=False))
old = CLOCK[0] - 2 * 24 * HOUR
S.push([{"store": "attendance", "id": "a-7", "data": {"id": "a-7", "type": "in", "at": CLOCK[0], "updatedAt": old}, "updatedAt": old}], WHO["s-never"])
check("a phone whose clock is two days behind: checked in, by the server's", shift() == ["s-in", "s-never", "s-night"], shift())
push("s-never", "attendance", {"id": "a-8", "type": "out", "at": CLOCK[0] + 1})

print("\nA check at the gate")
FAIL = {k: {"ok": False, "note": "bad"} if k in ("ac", "tyres") else {"ok": True, "photo": "u/x.jpg" if p else ""} for k, p in S.GATE_ITEMS}


def gate(rid, who="drv"):
    push(who, "gatechecks", {"id": rid, "busId": "b-1", "regNo": "XX00 TT 0001", "driverId": "d-1", "driverName": "Named Driver", "startedAt": S.now_ms() - 1000,
                             "date": "2026-12-17", "selfie": "u/s.jpg", "status": "open", "items": {}})
    return dict(rec("gatechecks", rid), items=FAIL, status="awaiting")


w = gate("gc-1")
check("a check that is filled in alerts nobody", sent() == {}, "")
r = push("drv", "gatechecks", w)
got = sent()
check("sent to the office: the owners, and the supervisors who are on shift, once each", landed(r) and set(got) == ALL, "%s %s" % (r, sorted(got)))
at = "/next/?open=waiting&id=gc-1"
check("...in English", got.get("own2-1") == {"title": "XX00 TT 0001 is waiting at the gate", "body": "2 things failed. Let it go or hold it.", "url": at,
                                             "tag": "gate-gc-1", "event": "waiting", "id": "gc-1"}, got.get("own2-1"))
check("...in Hindi", got.get("own-1") == {"title": "XX00 TT 0001 गेट पर रुकी है", "body": "2 चीज़ें ठीक नहीं। जाने दें या रोकें।", "url": at,
                                          "tag": "gate-gc-1", "event": "waiting", "id": "gc-1"}, got.get("own-1"))
check("the same save again, its answer lost: none", landed(again()) and sent() == {}, "")
r = push("drv", "gatechecks", dict(rec("gatechecks", "gc-1"), remark="since yesterday"))
check("something else written on it while it waits: none", landed(r) and rec("gatechecks", "gc-1")["remark"] == "since yesterday" and sent() == {}, r)
h = dict(rec("gatechecks", "gc-1"), status="held", decision={"verdict": "hold", "reason": "tyre worn"})
r = push("own", "gatechecks", h)
got = sent()
check("held: everybody but the one who held it, in the place of the first alert", landed(r) and set(got) == ALL - {"own-1"}
      and got["s-in"] == {"title": "XX00 TT 0001 is held at the gate", "body": "It stays until it is checked again.", "url": "/next/?open=held&id=gc-1",
                          "tag": "gate-gc-1", "event": "held", "id": "gc-1"}, "%s %s" % (r, got))
check("the same hold again: none", landed(again()) and sent() == {}, "")
push("drv", "gatechecks", dict(rec("gatechecks", "gc-1"), status="open"))
push("drv", "gatechecks", dict(rec("gatechecks", "gc-1"), items=dict(FAIL, ac={"ok": True, "photo": "u/x.jpg"}), status="awaiting"))
got = sent()
check("checked again and sent again: a new event, one thing failed", set(got) == ALL and got["own2-1"]["body"] == "1 thing failed. Let it go or hold it."
      and got["own-1"]["body"] == "1 चीज़ ठीक नहीं। जाने दें या रोकें।", got)
push("s-in", "gatechecks", dict(rec("gatechecks", "gc-1"), status="approved", decision={"verdict": "go", "reason": "spare fitted"}))
check("let go: nobody is told", sent() == {}, "")
push("s-in", "gatechecks", gate("gc-2", "s-in"))
check("a round the supervisor ran: not the one who ran it", set(sent()) == ALL - {"s-in"}, "")
push("s-night", "gatechecks", dict(rec("gatechecks", "gc-2"), status="held", decision={"verdict": "hold", "reason": "x"}))
got = sent()
check("held in Hindi, by another supervisor", set(got) == ALL - {"s-night"} and (got["own-1"]["title"], got["own-1"]["body"])
      == ("XX00 TT 0001 गेट पर रोकी गई", "दोबारा जाँच होने तक नहीं जाएगी।"), got)
os.environ["NEXT_AT_ROOT"] = "1"
push("drv", "gatechecks", gate("gc-3"))
check("where the new app answers the site's own address, a tap opens it there", sent().get("own-1", {}).get("url") == "/?open=waiting&id=gc-3", "")
del os.environ["NEXT_AT_ROOT"]
check("nobody is named in any of them", "Named" not in json.dumps(got) and "Person" not in json.dumps(got), got)

print("\nA driver's report")


def report(rid, **kw):
    return dict({"id": rid, "busId": "b-1", "driverId": "d-1", "category": "Brakes", "problem": "Brakes weak", "status": "open", "at": S.now_ms()}, **kw)


w = report("dr-1", unsafe=True)
r = push("drv", "driverreports", w)
got = sent()
check("with the tick: at once", landed(r) and set(got) == ALL and got["own2-1"] == {
    "title": "XX00 TT 0001 is not safe to drive", "body": "Reported by the crew.", "url": "/next/?open=unsafe&id=dr-1", "tag": "report-dr-1", "event": "unsafe",
    "id": "dr-1"} and (got["own-1"]["title"], got["own-1"]["body"]) == ("XX00 TT 0001 चलाना सुरक्षित नहीं", "क्रू ने बताया है।"), "%s %s" % (r, got))
check("the same report again: none", landed(again()) and sent() == {}, "")
push("s-in", "driverreports", dict(rec("driverreports", "dr-1"), status="addressed", jobId="j-1"))
push("s-in", "driverreports", dict(rec("driverreports", "dr-1"), status="open", jobId=None))
check("...nor when somebody else works on it", sent() == {} and rec("driverreports", "dr-1")["unsafe"] is True, "")
for odd in (False, "yes", 1, None, [True]):
    w = report("dr-odd-%s" % odd, unsafe=odd)
    r = push("drv", "driverreports", w)
    check("a tick that is none (%r): not kept, and nobody is alerted" % (odd,), landed(r) and "unsafe" not in rec("driverreports", w["id"])
          and sent() == {}, "%s %s" % (r, rec("driverreports", w["id"])))
    r = again(), push("drv", "driverreports", dict(w, status="cancelled"))
    check("...and the phone that still has it can send it again, and take the report back", landed(r[0]) and landed(r[1]) and sent() == {}, r)
push("s-in", "driverreports", report("dr-2", unsafe=True))
check("a supervisor's own report: not to them", set(sent()) == ALL - {"s-in"}, "")
push("drv", "driverreports", report("dr-3", unsafe=True, busId="b-none"))
got = sent()
check("a bus this server has not heard of", got["own2-1"]["title"] == "A bus is not safe to drive" and got["own-1"]["title"] == "एक बस चलाना सुरक्षित नहीं", got)
push("drv", "driverreports", report("dr-4", unsafe=True, status="cancelled"))
check("taken back before it got here: none", sent() == {}, "")

print("\nThe server's own reading of a report")
S.AI_REPORT_PER_CALL = 20
READS = {"unsafe": True}
meanwhile = [None]


def claude(method, path, payload):
    if meanwhile[0]:
        meanwhile[0]()
    return {"content": [{"type": "tool_use", "name": "record_draft", "input": {
        "title": "Brakes", "hi": "ब्रेक", "trade": "Brakes", "priority": "high", "unsafe": READS["unsafe"], "cause": "worn", "checks": [], "parts": [], "repeat": False}}]}


def read():
    return S.report_ai_tick(call=claude)[1]


READS["unsafe"] = False
read()
check("(what is here is read, and says safe)", sent() == {}, "")
push("drv", "driverreports", report("dr-5"))
check("a report without the tick: none yet", sent() == {}, "")
READS["unsafe"] = True
got = (read(), sent())
check("read as unsafe: everybody on shift, the reporter's words for it", got[0]["unsafe"] == 1 and set(got[1]) == ALL and got[1]["own2-1"] == {
    "title": "XX00 TT 0001 may not be safe to drive", "body": "Look at the driver's report.", "url": "/next/?open=maybeUnsafe&id=dr-5", "tag": "report-dr-5",
    "event": "maybeUnsafe", "id": "dr-5"} and (got[1]["own-1"]["title"], got[1]["own-1"]["body"])
    == ("XX00 TT 0001 चलाना असुरक्षित हो सकता है", "ड्राइवर की रिपोर्ट देखें।"), got)
push("own", "driverreports", dict(rec("driverreports", "dr-5"), problem="Brakes weak, and a noise"))
check("read again because its words changed, and unsafe as before: none", read()["unsafe"] == 1 and sent() == {}, "")
push("drv", "driverreports", report("dr-6", unsafe=True))
sent()
check("the tick and then the reading: one, the tick's", read()["unsafe"] == 1 and sent() == {}, "")
push("drv", "driverreports", report("dr-7"))
meanwhile[0] = lambda: push("drv", "driverreports", dict(rec("driverreports", "dr-7"), status="cancelled"))
check("taken back while it was read: none", read()["unsafe"] == 1 and sent() == {}, "")
push("drv", "driverreports", report("dr-8"))
both = threading.Barrier(2, timeout=10)
meanwhile[0] = both.wait
ts = [threading.Thread(target=read) for _ in range(2)]
for t in ts:
    t.start()
for t in ts:
    t.join(20)
meanwhile[0] = None
check("two servers read the same report at once: one", len(SENT) == len(ALL) and set(sent()) == ALL, SENT)
push("s-in", "driverreports", report("dr-9"))
read()
check("a supervisor's own report, read as unsafe: they hear that too, it is not theirs", set(sent()) == ALL, "")

print("\nWhat is no longer sent")
S.ingest_gps([{"vehicleReg": "XX00TT0001", "timestamp": "2026-12-17T01:00:00+05:30", "lat": 26.9, "lng": 75.7, "speedKph": 40, "ignition": True, "odometerKm": 5}])
check("a bus that moves at night: kept as an event, nobody is alerted", len(db("SELECT id FROM records WHERE store='gpsevents'")) == 1 and sent() == {}, "")
import coach_ai  # noqa: E402
to = coach_ai.week_of(S.now_ms())[2]
code, r = S.digest_tick(call=lambda *a: {"content": [{"type": "tool_use", "name": "record_summary", "input": {
    "headline": "A quiet week", "hi_headline": "शांत", "sections": [{"title": "Money", "lines": ["none"]}], "actions": []}}]}, now=to + 8 * HOUR)
check("the Monday summary: written, nobody is alerted", code == 200 and r["written"] and sent() == {}, r)

print("\nWhen it cannot be sent")
HOW[FCM + "own-1"], HOW[FCM + "own2-1"], HOW[FCM + "s-in"] = 500, 410, 404


def boom(*a):
    raise OSError("no way there")


HOW[FCM + "s-night"] = boom
r = push("drv", "gatechecks", gate("gc-4"))
told = [p for p, _, _ in SENT]
check("a service that fails, a phone that is gone and a line that is down: the save is taken, nothing is tried again", landed(r) and sorted(told)
      == ["own-1", "own2-1", "s-in"], "%s %s" % (r, told))
check("...and the phones the service says are gone are dropped, no others", set(rows()) == {"own-1", "s-out", "s-long", "s-night", "s-never"}, rows())
del SENT[:]
HOW.clear()
for who, name in (("own2", "own2-1"), ("s-in", "s-in")):
    http("/push/subscribe", {"subscription": sub(name), "lang": "en"}, who)
push("drv", "gatechecks", gate("gc-5"))
how = [k for _, _, k in SENT]
check("each is given five seconds, is wanted at once by the phone, and is worth sending for an hour", len(how) == 4 and all(
    k.get("timeout") == 5 == S.ALERT_SEC and k.get("ttl") == 3600 and k.get("headers") == {"Urgency": "high"} for k in how), how)
sent()
S.ALERT_SEC = 0.6
for who in ALL:
    HOW[FCM + who] = lambda: time.sleep(0.4)
t0 = time.time()
push("drv", "gatechecks", gate("gc-6"))
took = time.time() - t0
check("side by side: four phones of 0.4 seconds each do not take 1.6", took < 1.2 and set(sent()) == ALL, took)
let = threading.Event()
HOW[FCM + "own-1"] = lambda: let.wait(20)
batch = [gate("gc-7"), gate("gc-8"), report("dr-10", unsafe=True)]
t0 = time.time()
r = S.push([{"store": "driverreports" if d["id"][0] == "d" else "gatechecks", "id": d["id"], "data": dict(d, updatedAt=S.now_ms() + 60), "updatedAt": S.now_ms() + 60}
            for d in batch], WHO["drv"])
took = time.time() - t0
check("a service that never answers: the save waits its time once, whatever number of events it brought", r["applied"] == 3 and took < 1.6, (r, took))
let.set()
time.sleep(0.5)
check("...and the others have had all three", sorted(p for p, _, _ in SENT if p != "own-1") == sorted(list(ALL - {"own-1"}) * 3),
      sorted(p for p, _, _ in SENT))
del SENT[:]
HOW.clear()
S.ALERT_SEC = 5
broken, S._on_shift = S._on_shift, boom
r = push("drv", "gatechecks", gate("gc-9"))
S._on_shift = broken
check("something is wrong with the alerts themselves: the save is taken all the same", landed(r) and rec("gatechecks", "gc-9")["status"] == "awaiting", r)
del SENT[:]
S._WEBPUSH = False
r = push("drv", "gatechecks", gate("gc-10"))
check("a server that cannot send: the save is taken, and the app is told so", landed(r) and sent() == {} and http("/push/vapid")[1]["enabled"] is False, r)
S._WEBPUSH = True
db("DELETE FROM alertsubs WHERE uid='own'")
for what, fn in (("the server's own reading of a report is the first thing it does", lambda: S._alert("waiting", rec("gatechecks", "gc-10"))),
                 ("a phone is switched on", lambda: S.alert_on(sub("own-1"), "hi", "own"))):
    S._SECRET = None                    # as in a server that has just started: it reads this under the lock when it first needs it
    first = threading.Thread(target=fn, daemon=True)
    first.start()
    first.join(4)
    check("a server that has only just started, and %s: it does not wait for itself" % what, not first.is_alive(), "")
    if first.is_alive():
        S._lock.release()               # or nothing after this gets an answer
check("...and both did their work", set(sent()) == ALL - {"own-1"} and "own-1" in rows(), rows())
class Collides:
    """A database on which another server makes the alerts' table in this very moment."""
    def __init__(self, c):
        self.c = c

    def __getattr__(self, name):
        return getattr(self.c, name)

    def execute(self, sql, *args):
        if "CREATE TABLE" in sql and "alertsubs" in sql:
            raise RuntimeError("duplicate key")
        return self.c.execute(sql, *args)


real, S._connect, S._SCHEMA_OK = S._connect, lambda: Collides(real()), False
try:
    S.db().close()
    up = S._SCHEMA_OK
except RuntimeError:
    up = False
S._connect = real
check("two servers make the table at once, and one of them cannot: it starts all the same", up, "")

print("\nThe older app's test")
st, r = http("/push/test", {}, "s-out")
got = sent()
check("goes to one's own phones, on shift or not", st == 200 and r == {"ok": True, "sent": 1, "webpush": True} and set(got) == {"s-out"}
      and got["s-out"]["title"] == "Garage Saathi", (st, r, got))
check("...and to none of anybody else's", http("/push/test", {}, "drv") == (200, {"ok": True, "sent": 0, "webpush": True}) and sent() == {}, "")

print("\nWhat ends it")


def after(what, *ended):
    push("drv", "gatechecks", gate("gc-end-" + secrets.token_hex(3)))
    got = set(sent())
    check("%s: no alert, and the phone's row is gone" % what, got == ALL - set(ended) and not set(ended) & set(rows()), "%s %s" % (sorted(got), sorted(rows())))
    ALL.difference_update(ended)


for who, name in (("own", "own-1"),):
    check("(a session that ran out ends nothing: the row knows the PIN, not the session)", S.user_for_token("own.1.x") is None and name in rows(), "")
S.set_pin("own", "%06d" % secrets.randbelow(1000000))
after("a new PIN", "own-1")
db("INSERT INTO disabledlogins(id,at) VALUES(?,?)", "s-night", S.now_ms())
after("a login turned off", "s-night")
db("UPDATE users SET role='store' WHERE id=?", "s-in")
after("another role", "s-in")
db("DELETE FROM users WHERE id=?", "own2")
after("a login taken away", "own2-1")
check("the others keep theirs, off shift as they are", set(rows()) == {"s-out", "s-long", "s-never"}, rows())

print("\n%s" % ("FAILED: %d" % len(FAILS) if FAILS else "ok, alerts"))
sys.stdout.flush()
os._exit(1 if FAILS else 0)
