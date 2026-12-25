"""Who changed what: the server's change log (docs/v2/plan/saathi-next-changelog-ui.md).

Every accepted write a signed-in person pushes leaves one row: what kind of change, who, and each field's old and
new value. Replays, refusals and stamp-only writes leave none. Only the owner reads it, through GET /changelog, and
/pull never carries it.

Run: python3 test_changelog.py
"""
import base64
import json
import os
import secrets
import tempfile
import threading
import time
import urllib.request
import urllib.error

_tmp = tempfile.mkdtemp(prefix="gs-changelog-")
os.environ["DB_PATH"] = os.path.join(_tmp, "test.db")
os.environ["UPLOADS_DIR"] = os.path.join(_tmp, "uploads")
for _k in ("TURSO_URL", "TURSO_DATABASE_URL", "DATABASE_URL"):
    os.environ.pop(_k, None)

import sync_server as S  # noqa: E402

fails = []


def check(name, cond):
    print(("  ok  " if cond else " FAIL ") + name)
    if not cond:
        fails.append(name)


OWNER = {"id": "u-owner", "role": "owner", "name": "Test Owner"}
SUPER = {"id": "u-sup", "role": "supervisor", "name": "Test Supervisor"}
CREWM = {"id": "u-crewm", "role": "crewmanager", "name": "Test Crew Manager"}
DRIVER = {"id": "u-drv", "role": "driver", "name": "Test Driver"}


def push(actor, store, data, upd=None):
    return S.push([{"store": store, "id": data["id"], "updatedAt": upd or S.now_ms(), "data": data}], actor)


def log(**kw):
    return S.read_changelog(**kw)["rows"]


AT = S.now_ms() - 86400000


def fill(**kw):
    d = {"id": "f-1", "busId": "bus-1", "litres": 375, "cost": 35562, "odometer": 239965, "at": AT}
    d.update(kw)
    return d


print("Writes")
check("crew manager adds a fill", push(CREWM, "fuel", fill())["applied"] == 1)
rows = log(store="fuel", rid="f-1")
check("an add is logged once, by the crew manager", len(rows) == 1 and rows[0]["action"] == "add"
      and rows[0]["by"] == "u-crewm" and rows[0]["byRole"] == "crewmanager")
check("an add keeps the new values as [null, now]", rows and rows[0]["fields"].get("litres") == [None, 375])
check("an add keeps no stamp or id", rows and not any(k.startswith("_") or k in ("id", "updatedAt") for k in rows[0]["fields"]))

time.sleep(0.01)
check("the replay of the same fill is applied", push(CREWM, "fuel", fill())["applied"] == 1)
check("a replay writes nothing", len(log(store="fuel", rid="f-1")) == 1)

time.sleep(0.01)
push(OWNER, "fuel", fill(litres=357, cost=33900))
rows = log(store="fuel", rid="f-1")
check("an edit is logged, newest first", len(rows) == 2 and rows[0]["action"] == "edit" and rows[0]["by"] == "u-owner")
check("an edit names each changed field with old and new",
      rows and rows[0]["fields"] == {"litres": [375, 357], "cost": [35562, 33900]})
check("every line says which fill it is about, though its bus and its day did not move",
      all(x["about"] == {"busId": "bus-1", "at": AT} for x in rows))
check("and who by name, as it was then", [x["byName"] for x in rows] == ["Test Owner", "Test Crew Manager"])

time.sleep(0.01)
push(OWNER, "fuel", fill(litres=357, cost=33900, updatedAt=S.now_ms() + 5))
check("a stamp-only write logs nothing", len(log(store="fuel", rid="f-1")) == 2)

time.sleep(0.01)
gone = S.now_ms()
push(OWNER, "fuel", fill(litres=357, cost=33900, _deleted=True), gone)
rows = log(store="fuel", rid="f-1")
check("a delete is logged as delete", rows and rows[0]["action"] == "delete")
check("and keeps what the fill held", rows and rows[0]["fields"].get("litres") == [357, None]
      and rows[0]["fields"].get("cost") == [33900, None])
time.sleep(0.01)
# as the calendar's Put back sends it: a fill comes back only by `_deleted: false` that is named (contract 4.4)
S.push([{"store": "fuel", "id": "f-1", "updatedAt": S.now_ms(), "base": gone, "touched": ["_deleted"],
         "data": fill(litres=357, cost=33900, _deleted=False)}], OWNER)
rows = log(store="fuel", rid="f-1")
check("a restore is logged as restore", rows and rows[0]["action"] == "restore")
check("and says what the fill holds again", rows and rows[0]["fields"].get("litres") == [None, 357])

print("Refusals and skips")
n = len(log())
r = push(DRIVER, "fuel", fill(id="f-2"))
check("a driver's fill is refused", r["rejected"] == 1)
check("a refused write logs nothing", len(log()) == n)
push(OWNER, "usage", {"id": "us-1", "userId": "u-owner", "day": "2026-12-16", "counts": {"n:today": 3}})
check("usage is not logged", not log(store="usage"))
push(OWNER, "buses", {"id": "bus-9", "regNo": "MP09 AB 1234", "photo": "data:image/jpeg;base64," + "A" * 5000,
                      "notes": "x" * 500})
rows = log(store="buses", rid="bus-9")
check("a photo is named, not copied", rows and rows[0]["fields"].get("photo") == [None, "(photo)"])
check("long text is cut at 200", rows and len(rows[0]["fields"]["notes"][1]) == 201)
S.push([{"store": "fuel", "id": "f-3", "updatedAt": S.now_ms(), "data": fill(id="f-3")}])
check("a write with no person (the server's own) is not logged", not log(store="fuel", rid="f-3"))

push(CREWM, "attendance", {"id": "at-1", "userId": "u-crewm", "day": "2026-12-16", "inAt": AT})
check("a new check-in is not logged: the record says who and when", not log(store="attendance"))
time.sleep(0.01)
push(OWNER, "attendance", {"id": "at-1", "userId": "u-crewm", "day": "2026-12-16", "inAt": AT + 3600000})
rows = log(store="attendance")
check("a changed one is", len(rows) == 1 and rows[0]["action"] == "edit" and rows[0]["fields"] == {"inAt": [AT, AT + 3600000]})
M1, M2 = {"userId": "u-m1", "task": "pads"}, {"userId": "u-m2", "task": "belt"}
card = {"id": "jc-1", "busId": "bus-9", "status": "open", "assignees": [M1, M2], "tasks": []}
push(OWNER, "jobcards", card)
time.sleep(0.01)
push(OWNER, "jobcards", dict(card, assignees=[M2]))
rows = log(store="jobcards", rid="jc-1")
check("what the server keeps for itself is no change of its own",
      len(rows) == 2 and list(rows[0]["fields"]) == ["assignees"])

print("What moved inside a record")
LIC = {"license": {"number": "MP-1", "expiry": AT, "photo": "https://x/1.jpg", "at": 1, "by": "u-a"}, "pan": {"number": "P"}}
push(OWNER, "drivers", {"id": "d-1", "name": "Ramesh", "docs": LIC})
time.sleep(0.01)
push(OWNER, "drivers", {"id": "d-1", "name": "Ramesh", "docs": dict(LIC, license=dict(LIC["license"], expiry=AT + 86400000, at=2, by="u-owner"))})
rows = log(store="drivers", rid="d-1")
check("a licence's new date is named, old and new, and nothing else of the papers",
      rows[0]["fields"] == {"docs/license/expiry": [AT, AT + 86400000]} and rows[0]["about"] == {"name": "Ramesh"})
PAPERS = [{"type": "Insurance", "number": "1", "expiry": AT}, {"type": "Road tax", "expiry": AT}]
push(OWNER, "buses", {"id": "bus-7", "regNo": "MP09 AB 7777", "docs": PAPERS})
time.sleep(0.01)
push(OWNER, "buses", {"id": "bus-7", "regNo": "MP09 AB 7777", "docs": [PAPERS[1], dict(PAPERS[0], expiry=AT + 5)]})
check("a bus's papers are told apart by what they are, not by their place in the list",
      log(store="buses", rid="bus-7")[0]["fields"] == {"docs/Insurance/expiry": [AT, AT + 5]})
stop = lambda n: {"id": "st-%d" % n, "name": "Stop %d" % n, "lat": 22.7, "lng": 75.8, "radiusM": 200}
stops = lambda was, now: S.changelog_entry({"stops": [stop(n) for n in was]}, {"stops": [stop(n) for n in now]}, "routes")
check("of a list, only what came and what went", stops([1, 2], [1, 3]) == ("edit", {"stops": [[{"name": "Stop 2"}], [{"name": "Stop 3"}]]}))
check("the same entries in another order are a change too", stops([1, 2], [2, 1]) == ("edit", {"stops": ["(changed)", "(changed)"]}))
came = stops([1], [1] + list(range(10, 19)))[1]["stops"][1]
check("of many new ones the first six, and how many more", len(came) == 7 and came[6] == 3 and came[0] == {"name": "Stop 10"})

print("Lists that are filled in")
NIGHT = time.strftime("%Y-%m-%d", time.gmtime(time.time() + 19800))
push(SUPER, "nightlist", {"id": "nl-" + NIGHT, "date": NIGHT, "buses": {"bus-7": {"running": True}}})
time.sleep(0.01)
push(CREWM, "nightlist", {"id": "nl-" + NIGHT, "date": NIGHT, "buses": {"bus-7": {"running": True}, "bus-9": {"running": True}}})
check("one bus more on tonight's list is not logged", not log(store="nightlist"))
time.sleep(0.01)
push(CREWM, "nightlist", {"id": "nl-" + NIGHT, "date": NIGHT, "buses": {"bus-7": {"running": False}, "bus-9": {"running": True}}})
rows = log(store="nightlist")
check("a bus taken off it is, by its own name", len(rows) == 1 and rows[0]["by"] == "u-crewm"
      and rows[0]["fields"] == {"buses/bus-7/running": [True, False]} and rows[0]["about"] == {"date": NIGHT})
GATE = {"busId": "bus-7", "regNo": "MP09 AB 7777", "date": NIGHT}
filling = []
S._log_change(filling, "gatechecks", "gc-1", dict(GATE, status="open", items={}), dict(GATE, status="open", items={"ac": {"ok": True}}), DRIVER)
S._log_change(filling, "gatechecks", "gc-1", dict(GATE, status="open", items={}), dict(GATE, status="awaiting", items={"ac": {"ok": False}}), DRIVER)
S._log_change(filling, "gatechecks", "gc-1", None, dict(GATE, status="open", items={}), DRIVER)
check("a gate check is not logged while its driver fills it in", not filling)
S._log_change(filling, "gatechecks", "gc-1", dict(GATE, status="awaiting", items={"ac": {"ok": False, "note": "warm"}}),
              dict(GATE, status="approved", items={"ac": {"ok": False, "note": "warm"}}, decision={"verdict": "go"}), SUPER)
S._log_change(filling, "gatechecks", "gc-1", dict(GATE, status="held", items={"ac": {"ok": False, "note": "warm"}}),
              dict(GATE, status="awaiting", items={"ac": {"ok": True, "note": "warm", "at": 5}}), DRIVER)
said = [json.loads(x[9]) for x in filling]
check("the office's decision on it is", said[0].get("status") == ["awaiting", "approved"])
check("and an item changed after it was held", len(said) == 2 and said[1].get("items/ac/ok") == [False, True] and "items/ac/at" not in said[1])

print("The log and the save")
many = [{"store": "parts", "id": "p-many-%d" % i, "updatedAt": S.now_ms(), "data": {"id": "p-many-%d" % i, "name": "Part %d" % i, "qty": i}}
        for i in range(250)]
check("a push of 250 records leaves 250 lines", S.push(many, OWNER)["applied"] == 250
      and len([x for x in log(store="parts", limit=500) if x["recId"].startswith("p-many-")]) == 250)
c = S.db(); c.execute("ALTER TABLE changelog RENAME TO changelog_away"); c.commit(); c.close()
check("a log that cannot be written costs nobody their save", push(OWNER, "fuel", fill(id="f-9"))["applied"] == 1)
c = S.db()
there = c.execute("SELECT COUNT(*) FROM records WHERE store='fuel' AND id='f-9'").fetchone()[0]
c.execute("ALTER TABLE changelog_away RENAME TO changelog"); c.commit(); c.close()
check("and the save is there", there == 1)
# Not only the record that was pushed has a line: a part whose count its stock line moved, and the first of two suppliers
# who are one, have one each.
about = S._cl_about
def broken(*a): raise ValueError("told to")
S._cl_about = broken
try:
    got = [push(OWNER, "fuel", fill(id="f-10"))["applied"],
           push(OWNER, "parts", {"id": "p-odd", "name": "Odd part", "qty": 4})["applied"],
           S.push([{"store": "ledger", "id": "l-odd", "updatedAt": S.now_ms() + 1, "lines": 1,
                    "data": {"id": "l-odd", "partId": "p-odd", "type": "out", "qty": 1, "at": S.now_ms() + 1}}], OWNER)["applied"],
           push(OWNER, "vendors", {"id": "v-odd-1", "name": "Odd Works"})["applied"],
           push(OWNER, "vendors", {"id": "v-odd-2", "name": "odd works", "phone": "000"})["applied"]]
except Exception as e:
    got = repr(e)
S._cl_about = about
c = S.db()
held = {i: json.loads((c.execute("SELECT data FROM records WHERE id=?", (i,)).fetchone() or ["{}"])[0]) for i in ("p-odd", "v-odd-1")}
c.close()
check("nor does a line that cannot be made: the record, a part's count, a supplier's phone (%s)" % got,
      got == [1] * 5 and held["p-odd"].get("qty") == 3 and held["v-odd-1"].get("phone") == "000")

print("What an odd record cannot do to it")
# What moved in a list was looked for entry against entry, under the lock every save of the fleet waits for: a list of
# 7,000 texts replaced by 7,000 others held them all for a minute (review of 22 Dec).
LONG = 1500
push(OWNER, "vendors", {"id": "v-long", "name": "Test Tyres", "tags": ["was %d" % i for i in range(LONG)]})
time.sleep(0.01)
t0 = time.time()
push(OWNER, "vendors", {"id": "v-long", "name": "Test Tyres", "tags": ["now %d" % i for i in range(LONG)]})
took = time.time() - t0
check("a long list replaced by another holds nobody up (%.2f s)" % took, took < 1.5)
check("and what moved in it is still said", log(store="vendors", rid="v-long")[0]["fields"].get("tags") ==
      [["was %d" % i for i in range(6)] + [LONG - 6], ["now %d" % i for i in range(6)] + [LONG - 6]])
time.sleep(0.01)
push(OWNER, "vendors", {"id": "v-two", "name": "Test Two", "tags": ["a", "a", "b", "a"]})
time.sleep(0.01)
push(OWNER, "vendors", {"id": "v-two", "name": "Test Two", "tags": ["b", "a", "c"]})
check("of an entry that stood there three times and stands there once, two are gone",
      log(store="vendors", rid="v-two")[0]["fields"].get("tags") == [["a", "a"], ["c"]])
# A card stored before texts were cleaned can hold half an emoji, which no database takes: its line failed, and every
# other line of that request with it.
c = S.db()
S._upsert_record(c, "jobcards", "jc-half", {"id": "jc-half", "busId": "bus-9", "status": "open", "problem": "Test noise \ud83d",
                                            "assignees": []}, S.now_ms() - 5000, S._base_rev(c))
c.commit(); c.close()
r = S.push([{"store": "jobcards", "id": "jc-half", "updatedAt": S.now_ms(), "data": {"id": "jc-half", "busId": "bus-9", "status": "open",
             "problem": "Test noise", "priority": "high", "assignees": []}},
            {"store": "fuel", "id": "f-half", "updatedAt": S.now_ms(), "data": fill(id="f-half")}], OWNER)
check("half an emoji in an old card costs neither its own line nor the others of that request", r["applied"] == 2
      and len(log(store="jobcards", rid="jc-half")) == 1 and len(log(store="fuel", rid="f-half")) == 1)
push(OWNER, "vendors", {"id": "v-never", "name": "Test Never", "_deleted": True})
check("a record that was deleted before it was ever sent leaves no line", not log(store="vendors", rid="v-never"))
wide = {"id": "v-wide", "name": "Test Wide", "k" * 300000: 1}
wide.update(("f%03d" % i, i) for i in range(400))
push(OWNER, "vendors", dict(wide))
time.sleep(0.01)
push(OWNER, "vendors", dict(wide, **dict([("f%03d" % i, i + 1) for i in range(400)] + [("k" * 300000, 2)])))
rows = log(store="vendors", rid="v-wide")
check("a record with hundreds of fields and a name without end stays small in it", len(rows) == 2
      and all(len(json.dumps(x)) < 20000 for x in rows) and len(rows[0]["fields"]) == 200)
real, S.changelog_entry = S.changelog_entry, lambda *a: 1 / 0
r = push(OWNER, "fuel", fill(id="f-err"))
S.changelog_entry = real
check("an error while a line is made costs nobody their save either", r["applied"] == 1)

print("Reading")
check("filter by person", all(x["by"] == "u-owner" for x in log(by="u-owner")) and log(by="u-owner"))
kinds = lambda **kw: set(x["store"] for x in log(limit=500, **kw))
check("several kinds at once", kinds(store="fuel,buses") == {"fuel", "buses"})
check("all but the kinds named", kinds(but="fuel,buses") == kinds() - {"fuel", "buses"} and kinds(but="fuel,buses"))
check("limit and more", S.read_changelog(limit=1)["more"] is True and len(S.read_changelog(limit=1)["rows"]) == 1)
OLD = S.now_ms() - (S.CHANGELOG_DAYS + 1) * 86400000


def plant(cid, at, store, rid):
    c = S.db()
    c.execute("INSERT INTO changelog(id,at,store,recid,action,byid,role,fields) VALUES(?,?,?,?,?,?,?,?)",
              (cid, at, store, rid, "edit", "u-owner", "owner", "{}"))
    c.commit()
    c.close()


def kept(cid):
    c = S.db()
    n = c.execute("SELECT COUNT(*) FROM changelog WHERE id=?", (cid,)).fetchone()[0]
    c.close()
    return n == 1


plant("cl-old", OLD, "buses", "bus-9")
check("a row past the window is not returned", not any(x["id"] == "cl-old" for x in log(store="buses", rid="bus-9")))
check("and is swept on read", not kept("cl-old"))
since = S.read_changelog()["since"]
check("the log says since when it is kept", since == min(x["at"] for x in log(limit=500)) and since > OLD)
for store in ("fuel", "def"):
    plant("cl-old-" + store, OLD, store, "f-1")
check("a diesel or AdBlue change has no time limit",
      any(x["id"] == "cl-old-fuel" for x in log(store="fuel", rid="f-1"))
      and any(x["id"] == "cl-old-def" for x in log(store="def", rid="f-1")) and kept("cl-old-fuel") and kept("cl-old-def"))
check("and is the oldest the log says it has", S.read_changelog()["since"] == OLD)
same = S.now_ms() + 1000
for i in range(5):
    plant("cl-same-%d" % i, same, "parts", "p-%d" % i)
got, page = [], S.read_changelog(store="parts", limit=2)
while True:
    got += [x["id"] for x in page["rows"]]
    if not page["more"]:
        break
    page = S.read_changelog(store="parts", limit=2, before=page["rows"][-1]["at"], last=page["rows"][-1]["id"])
check("changes of one millisecond are all on a page, each once",
      sorted(x for x in got if x.startswith("cl-same-")) == ["cl-same-%d" % i for i in range(5)] and len(got) == len(set(got)))


def pin():
    while True:
        p = "%04d" % secrets.randbelow(10000)
        if len(set(p)) > 2:
            return p


def get(base, path, auth=None):
    req = urllib.request.Request(base + path, headers={"Authorization": auth} if auth else {})
    try:
        with urllib.request.urlopen(req, timeout=10) as r:
            return r.status, json.loads(r.read() or b"{}"), r.headers.get("Cache-Control", "")
    except urllib.error.HTTPError as e:
        return e.code, {}, ""


print("GET /changelog")
from http.server import ThreadingHTTPServer  # noqa: E402
S.bootstrap()
srv = ThreadingHTTPServer(("127.0.0.1", 0), S.Handler)
base = "http://127.0.0.1:%d" % srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()
time.sleep(0.2)
tok = {}
for role in ("owner", "supervisor", "crewmanager", "store"):
    p = pin()
    u = S.create_user("Test " + role, role, p)
    tok[role] = "Bearer " + S.do_login(u["id"], p)["token"]
check("signed out is 401", get(base, "/changelog")[0] == 401)
for role in ("supervisor", "crewmanager", "store"):
    check(role + " is 403", get(base, "/changelog", tok[role])[0] == 403)
st, body, cc = get(base, "/changelog?store=fuel&id=f-1", tok["owner"])
check("the owner reads one record's changes", st == 200 and body["rows"] and all(x["recId"] == "f-1" for x in body["rows"]))
check("the answer is not cached", "no-store" in cc)
st, body, _ = get(base, "/changelog?not=fuel,buses", tok["owner"])
check("the page may ask for the rest", st == 200 and body["rows"] and not any(x["store"] in ("fuel", "buses") for x in body["rows"]))
check("a bad number is 400", get(base, "/changelog?limit=abc", tok["owner"])[0] == 400)


def post(path, body, auth):
    req = urllib.request.Request(base + path, data=json.dumps(body).encode(), headers={"Authorization": auth, "Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=10) as r:
        return json.loads(r.read())


p1, p2 = pin(), pin()
made = post("/auth/users", {"name": "New Man", "role": "mechanic", "pin": p1}, tok["supervisor"])["user"]
post("/auth/users/rename", {"id": made["id"], "name": "New Mann"}, tok["owner"])
post("/auth/users/rename", {"id": made["id"], "name": "New Mann"}, tok["owner"])
post("/auth/setpin", {"userId": made["id"], "pin": p2}, tok["supervisor"])
given = post("/auth/register-roster", {"crew": [{"id": "u-drv-new", "name": "Crew Man", "role": "driver"}]}, tok["supervisor"])
post("/auth/users/delete", {"id": made["id"]}, tok["owner"])
st, body, _ = get(base, "/changelog?store=users&id=" + made["id"], tok["owner"])
said = [(x["action"], x["byRole"], x["fields"]) for x in body["rows"]]
check("a login made, renamed, given a new PIN and removed is four lines, each with who did it", said == [
    ("delete", "owner", {"name": ["New Mann", None], "role": ["mechanic", None]}),
    ("edit", "supervisor", {"pin": [None, "(changed)"]}),
    ("edit", "owner", {"name": ["New Man", "New Mann"]}),
    ("add", "supervisor", {"name": [None, "New Man"], "role": [None, "mechanic"]})])
check("and says whose login it was", [x["about"] for x in body["rows"]] == [{"name": "New Mann"}] * 3 + [{"name": "New Man"}])
rows = log(store="users", rid="u-drv-new")
check("a login made from the crew list is there too", len(rows) == 1 and rows[0]["action"] == "add" and rows[0]["byRole"] == "supervisor")
# The apps send the login's record too, before the login is made or after it is changed: one thing done, one line.
push(SUPER, "users", {"id": "u-drv-two", "name": "Crew Two", "role": "driver"})
time.sleep(0.01)
post("/auth/register-roster", {"crew": [{"id": "u-drv-two", "name": "Crew Two", "role": "driver"}]}, tok["supervisor"])
rows = log(store="users", rid="u-drv-two")
check("a crew login whose record was sent first is one line, not two", len(rows) == 1 and rows[0]["action"] == "add")
time.sleep(0.01)
push(OWNER, "users", {"id": made["id"], "name": "New Mann", "role": "mechanic", "_deleted": True})
check("and one removed by an app that then sends its record as deleted stays at four", len(log(store="users", rid=made["id"])) == 4)
p3 = pin()
time.sleep(0.01)
push(OWNER, "users", {"id": "u-drv-two", "name": "Crew Second", "role": "driver", "pin": p3, "salt": "salt-" + p3, "pin_hash": "hash-" + p3,
                      "token": "token-" + p3})
rows = log(store="users", rid="u-drv-two")
check("a PIN somebody writes into a login's record by hand does not get into its line", rows[0]["fields"] == {"name": ["Crew Two", "Crew Second"]})
c = S.db()
kept = " ".join(str(r[0]) for r in c.execute("SELECT fields FROM changelog WHERE store='users'").fetchall())
c.close()
check("no PIN is in the log", kept and not any(x in kept for x in (p1, p2, p3, given["pins"]["u-drv-new"])))
# A picture deleted for good: no record, so nothing else would say who did it (25 Dec 2026).
SHOT = "data:image/jpeg;base64," + base64.b64encode(b"\xff\xd8\xff\xe0" + b"0" * 40).decode()
shots = [S.save_upload(SHOT, "127.0.0.1")["url"] for _ in range(2)]
names = [u.rsplit("/", 1)[-1] for u in shots]
try:
    post("/upload/delete", {"urls": shots}, tok["store"])
    check("the storekeeper may not delete a picture", False)
except urllib.error.HTTPError as e:
    check("the storekeeper may not delete a picture, and nothing is written of the try", e.code == 403 and not log(store="uploads"))
got = post("/upload/delete", {"urls": shots + [shots[0], "https://elsewhere.example/a.jpg"]}, tok["supervisor"])
rows = log(store="uploads")
check("two pictures deleted: two lines, each with who did it and which one", got == {"ok": True, "removed": 2}
      and sorted(x["recId"] for x in rows) == sorted(names)
      and all((x["action"], x["byRole"], x["fields"]) == ("delete", "supervisor", {"photo": ["/uploads/" + x["recId"], None]}) for x in rows))
check("deleted again: nothing was there, and nothing more is said", post("/upload/delete", {"urls": shots}, tok["owner"])["removed"] == 0
      and len(log(store="uploads")) == 2)
st, body, _ = get(base, "/pull?since=0", tok["owner"])
check("/pull never carries the change log",
      st == 200 and not any((r.get("store") == "changelog") for r in (body.get("records") or [])))
srv.shutdown()

print("\n" + ("%d failed" % len(fails) if fails else "all ok"))
raise SystemExit(1 if fails else 0)
