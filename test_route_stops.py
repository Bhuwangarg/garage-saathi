#!/usr/bin/env python3
"""A stop taken off a bus's route stays off, and a stop somebody else added meanwhile stays on.

The server keeps every stop a stored route has and a sent one has not: that is a phone that has not heard of it (contract
4.4, `routes.stops`). A removal was only the shorter list, so every stop taken off came back with the answer. A phone now
says which stops it took off, `stopsRemoved: [{id, removedAt, removedBy}]`, and that list only grows. Here the bodies are
what the phones send, made by hand: a phone of today (next/sheets/routes.js) and an older one (app.js, and Next before
this), which knows nothing of the list and sends the whole route it has. What must hold:

  - a stop taken off is off, whoever sends the route afterwards, with whatever stamp;
  - a stop that was added is there until somebody takes it off, whoever else wrote in between and in whichever order;
  - the last stop takes the route with it, unless somebody has added one meanwhile;
  - each phone shows after its next pull what the server has;
  - taking a stop off never makes an older copy win over what was changed since.

    python3 test_route_stops.py
"""
import json
import os
import random
import sys
import tempfile

os.environ["DB_PATH"] = tempfile.mktemp(suffix=".db")
os.environ.pop("ENABLE_DEMO_SEED", None)
for _k in ("DATABASE_URL", "TURSO_URL", "TURSO_DATABASE_URL"):
    os.environ.pop(_k, None)
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import sync_server as S  # noqa: E402

FAILS = []
ANN, BEN, CAT, DOT = [{"id": i, "role": r, "name": n} for i, r, n in (
    ("u-ann", "supervisor", "Ann"), ("u-ben", "supervisor", "Ben"), ("u-cat", "owner", "Cat"), ("u-dot", "supervisor", "Dot"))]
MIN = 60000
T = S.now_ms() - 600 * MIN                 # minute 0 of every case
COUNT = [0]


def check(label, cond, detail=""):
    print("  %s  %s" % ("ok " if cond else "FAIL", label))
    if not cond:
        if detail != "":
            print("        " + (detail if isinstance(detail, str) else json.dumps(detail, default=str))[:900])
        FAILS.append(label)


def case(name):
    print("\n" + name)


def row(rid):
    c = S.db()
    try:
        r = c.execute("SELECT data, updatedAt, rev FROM records WHERE store='routes' AND id=?", (rid,)).fetchone()
    finally:
        c.close()
    return (json.loads(r[0]), r[1], r[2]) if r else (None, 0, 0)


def names(r):
    """The stops of a route in their order, or 'gone'."""
    return "gone" if not r or r.get("_deleted") else " ".join(s["id"] for s in r.get("stops") or [])


def on(rid):
    return names(row(rid)[0])


def stop(sid, **more):
    return dict({"id": sid, "name": "Stop " + sid, "lat": 26.9, "lng": 75.8, "radiusM": 150, "schedTime": ""}, **more)


class Phone(object):
    """One phone and its copy of one route. `old`: it knows nothing of `stopsRemoved`."""

    def __init__(self, who, rid, old=False):
        self.who, self.rid, self.old, self.row, self.dirty = who, rid, old, None, False
        self.pull()

    def pull(self):
        there, stamp, _rev = row(self.rid)
        if there and (self.row is None or stamp > self.row["updatedAt"]):
            self.row, self.dirty = json.loads(json.dumps(there)), False

    def save(self, minute):
        self.row["updatedAt"], self.dirty = T + int(minute * MIN), True

    def add(self, minute, sid, **more):
        self.row.setdefault("stops", []).append(stop(sid, **more))
        self.save(minute)

    def edit(self, minute, sid, **more):
        for s in self.row["stops"]:
            if s["id"] == sid:
                s.update(more)
        self.save(minute)

    def remove(self, minute, sid):
        keep = [s for s in self.row["stops"] if s["id"] != sid]
        if keep or not self.old:            # the old app deletes the route as it stands, its last stop on it
            self.row["stops"] = keep
        if not self.old:
            self.row.setdefault("stopsRemoved", []).append({"id": sid, "removedAt": T + int(minute * MIN), "removedBy": self.who["id"]})
        if not keep:
            self.row["_deleted"] = True
        self.save(minute)

    def body(self):
        return json.loads(json.dumps({"store": "routes", "id": self.rid, "data": self.row, "updatedAt": self.row["updatedAt"]}))

    def send(self, answer=True, body=None):
        """One push and the pull behind it. `answer` False: the answer never comes, and the change is still owed."""
        r = S.push([body or self.body()], self.who)
        if answer:
            for s in r.get("same") or []:
                self.row["updatedAt"] = s["updatedAt"]
            self.dirty = False
            self.pull()
        return r


def new_route(*sids):
    COUNT[0] += 1
    rid = "rt-%d" % COUNT[0]
    S.push([{"store": "routes", "id": rid, "updatedAt": T, "data":
             {"id": rid, "busId": "b-%d" % COUNT[0], "name": "Bus %d" % COUNT[0], "stops": [stop(s) for s in sids], "updatedAt": T}}], CAT)
    return rid


def shows(rid, want, *phones):
    """What the server has, and what every phone shows after its next pull."""
    for p in phones:
        p.pull()
    got = [on(rid)] + [names(p.row) for p in phones]
    check("the route is: %s%s" % (want, ", on every phone" if phones else ""), got == [want] * len(got), got)


def landed(r):
    return r["applied"] == 1 and not r["refused"]


case("One person takes a stop off")
rid = new_route("a", "b", "c")
a = Phone(ANN, rid)
a.remove(1, "b")
r = a.send()
check("it is taken", landed(r), r)
shows(rid, "a c", a)
a.edit(2, "a", schedTime="06:30")
a.send()
shows(rid, "a c", a)
check("a later change of the route leaves it off", row(rid)[0]["stops"][0]["schedTime"] == "06:30")
check("who took it off is known", [(m["id"], m["removedBy"]) for m in row(rid)[0].get("stopsRemoved") or []] == [("b", "u-ann")],
      row(rid)[0])

case("The answer never came, and it is sent again")
rid = new_route("a", "b", "c")
a, b = Phone(ANN, rid), Phone(BEN, rid)
a.remove(1, "b")
a.send(answer=False)
rev = row(rid)[2]
r = a.send()
check("it is taken and nothing is stored again", landed(r) and row(rid)[2] == rev, r)
shows(rid, "a c", a, b)

case("...with a change of somebody else's in between")
rid = new_route("a", "b", "c")
a, b = Phone(ANN, rid), Phone(BEN, rid)
a.remove(1, "b")
a.send(answer=False)
b.pull()
b.add(2, "d")
b.send()
r = a.send()
check("it is taken", landed(r), r)
shows(rid, "a c d", a, b)

case("An older phone that has not pulled sends its whole copy afterwards")
rid = new_route("a", "b", "c")
a, o = Phone(ANN, rid), Phone(BEN, rid, old=True)
a.remove(1, "b")
a.send()
o.edit(2, "c", schedTime="07:15")
r = o.send()
check("its change is taken", landed(r) and row(rid)[0]["stops"][1].get("schedTime") == "07:15", [r, row(rid)[0]])
shows(rid, "a c", a, o)

case("...having added a stop")
rid = new_route("a", "b")
a, o = Phone(ANN, rid), Phone(BEN, rid, old=True)
a.remove(1, "b")
a.send()
o.add(2, "c")
r = o.send()
check("it is taken", landed(r), r)
shows(rid, "a c", a, o)

case("...with a stamp older than the removal, sent after it")
rid = new_route("a", "b")
a, o = Phone(ANN, rid), Phone(BEN, rid, old=True)
o.add(1, "c")
a.remove(2, "b")
a.send()
r = o.send()
check("its new stop is taken", landed(r), r)
shows(rid, "a c", a, o)

case("...and it has only changed the stop that is off")
rid = new_route("a", "b")
a, o = Phone(ANN, rid), Phone(BEN, rid, old=True)
a.remove(1, "b")
a.send()
o.edit(2, "b", name="Another name")
r = o.send()
check("it is taken: nothing of it is left", landed(r), r)
shows(rid, "a", a, o)

case("...and its clock is far ahead")
rid = new_route("a", "b")
a, o = Phone(ANN, rid), Phone(BEN, rid, old=True)
a.remove(1, "b")
a.send()
o.edit(3000, "b", name="Another name")
r = o.send()
check("it is taken, and not called the same as what stands here", landed(r) and not r.get("same"), r)
shows(rid, "a", a)

rid = new_route("a", "b")
a, o = Phone(ANN, rid), Phone(BEN, rid, old=True)
a.remove((S.now_ms() - T) / float(MIN) + 4, "b")
a.send()
o.edit(3000, "b", name="Another name")
r = o.send()
check("nor when the removal is from a clock four minutes ahead", landed(r) and not r.get("same") and on(rid) == "a", r)

case("...and its stamp is the very one of the removal")
rid = new_route("a", "b")
a, o = Phone(ANN, rid), Phone(BEN, rid, old=True)
a.remove(1, "b")
a.send()
o.edit(1, "b", name="Another name")
r = o.send()
check("it is taken", landed(r), r)
shows(rid, "a", a, o)

case("...and the stop that is off is the only one it knew")
rid = new_route("b")
a, o = Phone(ANN, rid), Phone(BEN, rid, old=True)
o.edit(1, "b", name="Another name")
a.add(2, "c")
a.remove(3, "b")
a.send()
rev = row(rid)[2]
r = o.send()
check("nothing of it is left: it is taken, and nothing stored", landed(r) and row(rid)[2] == rev, r)
shows(rid, "c", a, o)

case("Two people take off one stop each, both without signal")
for first, second in ((0, 1), (1, 0)):
    rid = new_route("a", "b", "c", "d")
    two = [Phone(ANN, rid), Phone(BEN, rid)]
    two[0].remove(1, "b")
    two[1].remove(2, "c")
    rs = [two[first].send(), two[second].send()]
    check("both are taken, the %s sent first" % ("earlier" if first == 0 else "later"), all(landed(r) for r in rs), rs)
    shows(rid, "a d", *two)

case("Two people take off the same stop")
rid = new_route("a", "b")
a, b = Phone(ANN, rid), Phone(BEN, rid)
a.remove(1, "b")
b.remove(2, "b")
a.send()
r = b.send()
check("it is taken once", landed(r) and len(row(rid)[0]["stopsRemoved"]) == 1, [r, row(rid)[0]])
shows(rid, "a", a, b)
check("the first one took it off", row(rid)[0]["stopsRemoved"][0]["removedBy"] == "u-ann", row(rid)[0])

case("One takes a stop off, another adds one, both without signal")
for add_at, sent_first in ((1, "add"), (1, "remove"), (3, "add"), (3, "remove")):
    rid = new_route("a", "b")
    a, b = Phone(ANN, rid), Phone(BEN, rid)
    a.remove(2, "b")
    b.add(add_at, "c")
    rs = [p.send() for p in ((b, a) if sent_first == "add" else (a, b))]
    check("both are taken: added %s the removal, the %s sent first" % ("before" if add_at == 1 else "after", sent_first),
          all(landed(r) for r in rs), rs)
    shows(rid, "a c", a, b)

case("One takes the LAST stop off, another adds one, both without signal")
for add_at, sent_first in ((1, "add"), (1, "remove"), (3, "add"), (3, "remove")):
    for old in (False, True):
        rid = new_route("a")
        a, b = Phone(ANN, rid), Phone(BEN, rid, old=old)
        a.remove(2, "a")
        b.add(add_at, "c")
        rs = [p.send() for p in ((b, a) if sent_first == "add" else (a, b))]
        check("both are taken: added %s the removal%s, the %s sent first" % (
              "before" if add_at == 1 else "after", " on an older phone" if old else "", sent_first), all(landed(r) for r in rs), rs)
        shows(rid, "c", a, b)

case("The last stop goes, and the route with it")
rid = new_route("a", "b")
a, b, o = Phone(ANN, rid), Phone(BEN, rid), Phone(CAT, rid, old=True)
a.remove(1, "a")
b.remove(2, "b")
rs = [a.send(), b.send()]
check("two people took off the two stops, neither knowing of the other", all(landed(r) for r in rs), rs)
shows(rid, "gone", a, b)
o.edit(3, "a", name="Another name")
r = o.send()
check("an older phone that changed a stop of it afterwards does not bring it back", landed(r), r)
shows(rid, "gone", a, b, o)

case("The last stop goes on the phone whose stamp is the older one")
rid = new_route("a", "b")
a, b = Phone(ANN, rid), Phone(BEN, rid)
a.remove(1, "a")
a.remove(1.5, "b")
b.edit(2, "a", schedTime="05:00")
b.send()
r = a.send()
check("it is taken", landed(r), r)
shows(rid, "gone", a, b)

case("An older phone that takes the last stop off, as it always has")
rid = new_route("a")
o = Phone(ANN, rid, old=True)
o.remove(1, "a")
o.send()
shows(rid, "gone", o)
rid = new_route("a", "b")
a, o = Phone(BEN, rid), Phone(ANN, rid, old=True)
a.remove(1, "b")
a.send()
o.pull()
o.remove(2, "a")
o.send()
shows(rid, "gone", a, o)
check("and the stops taken off are known", [m["id"] for m in row(rid)[0].get("stopsRemoved") or []] == ["b", "a"], row(rid)[0])
for sent_first in ("add", "remove"):
    for add_at in (1, 3):
        rid = new_route("a")
        o, b = Phone(ANN, rid, old=True), Phone(BEN, rid)
        o.remove(2, "a")
        b.add(add_at, "c")
        rs = [p.send() for p in ((b, o) if sent_first == "add" else (o, b))]
        check("another added one %s it, the %s sent first: both are taken" % ("before" if add_at == 1 else "after", sent_first),
              all(landed(r) for r in rs), rs)
        shows(rid, "c", o, b)

case("The last stop is taken off, the answer never comes, and somebody has added one when it is sent again")
for add_at in (1, 3):
    rid = new_route("a")
    a, b = Phone(ANN, rid), Phone(BEN, rid)
    a.remove(2, "a")
    a.send(answer=False)
    b.add(add_at, "c")
    b.send()
    rev = row(rid)[2]
    r = a.send()
    check("it is taken, and nothing stored again: added %s it" % ("before" if add_at == 1 else "after"), landed(r) and row(rid)[2] == rev, r)
    shows(rid, "c", a, b)

case("Dropping a stop does not make an older copy win over what was changed since")
rid = new_route("a", "b")
a, o = Phone(ANN, rid), Phone(BEN, rid, old=True)
o.edit(1, "b", schedTime="09:00")
a.remove(2, "b")
a.edit(3, "a", schedTime="06:30")
a.send()
o.send()
check("the time set since stands", row(rid)[0]["stops"][0]["schedTime"] == "06:30", row(rid)[0])
shows(rid, "a", a, o)

case("An older removal beside a newer change of another stop")
rid = new_route("a", "b")
a, b = Phone(ANN, rid), Phone(BEN, rid)
a.remove(1, "b")
b.edit(2, "a", schedTime="06:30")
b.edit(2, "b", schedTime="07:30")
b.send()
r = a.send()
check("the removal is taken and the change stands", landed(r) and row(rid)[0]["stops"][0]["schedTime"] == "06:30", [r, row(rid)[0]])
shows(rid, "a", a, b)

case("A request given up on the way lands behind the next one of the same phone")
rid = new_route("a", "b", "c")
a = Phone(ANN, rid)
a.edit(1, "a", schedTime="06:00")
slow = a.body()
a.remove(2, "b")
a.send()
S.push([slow], ANN)
shows(rid, "a c", a)

case("...an older phone added a stop and took it off again before the first request was through")
rid = new_route("a", "b")
o = Phone(ANN, rid, old=True)
o.add(1, "c")
slow = o.body()
o.remove(2, "c")
o.send()
S.push([slow], ANN)
shows(rid, "a b", o)
rid = new_route("a", "b")
o, b = Phone(ANN, rid, old=True), Phone(BEN, rid)
o.add(1, "c")
slow = o.body()
b.edit(1.5, "a", schedTime="06:30")
b.send()
o.remove(2, "c")
o.edit(2, "a", schedTime="06:30")
o.send()
S.push([slow], ANN)
shows(rid, "a b", o, b)

case("A save that changed nothing, its answer lost, is sent again after the last stop went on a phone whose clock is behind")
rid = new_route("a")
a, b = Phone(ANN, rid), Phone(BEN, rid)
b.edit(5, "a", schedTime="")
b.send(answer=False)
a.remove(3, "a")
a.send()
r = b.send()
check("it is taken", landed(r), r)
shows(rid, "gone", a, b)

case("A route deleted before the server kept these lists")
rid = new_route("a")
o = Phone(ANN, rid, old=True)
c = S.db()
c.execute("UPDATE records SET data=?, updatedAt=? WHERE store='routes' AND id=?",
          (json.dumps(dict(row(rid)[0], _deleted=True, updatedAt=T + 5 * MIN)), T + 5 * MIN, rid))
c.commit()
c.close()
o.add(2, "c")
r = o.send()
check("an older copy does not bring it back, and its phone is told", [x["reason"] for x in r["refused"]] == ["stale"], r)
shows(rid, "gone", o)

case("Who took a stop off is who sent it, whatever the phone says")
rid = new_route("a", "b")
a = Phone(ANN, rid)
a.remove(1, "b")
a.row["stopsRemoved"][0]["removedBy"] = "u-somebody"
a.send()
check("it is the one who is signed in", row(rid)[0]["stopsRemoved"][0]["removedBy"] == "u-ann", row(rid)[0])

case("What the page of changes says")
rid = new_route("a", "b")
a = Phone(ANN, rid)
a.remove(1, "b")
a.send()
said = S.read_changelog(store="routes", rid=rid, limit=10)["rows"]
top = said[0]
fields = top["fields"] if isinstance(top["fields"], dict) else json.loads(top["fields"])
check("the stops changed, by whom, and the list kept for the server is not on it", list(fields) == ["stops"] and "u-ann" in json.dumps(top), top)

case("Odd values in the list stop nothing")
for odd in (None, "b", 7, {"id": "b"}, [None, 7, "b", {"id": None}, {"id": ["b"]}, {"id": 7}, {"id": ""}, {}]):
    rid = new_route("a", "b")
    a = Phone(ANN, rid)
    a.row["stopsRemoved"] = odd
    a.edit(1, "a", schedTime="06:30")
    r = a.send()
    check("%s: the change is taken and no stop goes" % json.dumps(odd)[:40], landed(r) and on(rid) == "a b", [r, row(rid)[0]])
    b = Phone(BEN, rid)
    b.row["stopsRemoved"] = [{"id": "b"}]
    b.row["stops"] = [None, 7, "x"] + b.row["stops"]
    b.save(2)
    r = b.send()
    ids = [s["id"] for s in row(rid)[0]["stops"] if isinstance(s, dict)]
    check("  and a removal beside it holds", landed(r) and ids == ["a"], [r, row(rid)[0]])

case("200 days drawn from fixed seeds: four phones, one of them old; added, taken off, changed, no signal, answers lost")
bad = []
for seed in range(200):
    R = random.Random(seed)
    rid = new_route("s0", "s1")
    phones = [Phone(ANN, rid), Phone(BEN, rid), Phone(CAT, rid), Phone(DOT, rid, old=True)]
    added, off, n, minute, told = {"s0", "s1"}, set(), 2, 1.0, []
    for _step in range(24):
        minute += R.choice((0.5, 1, 7))
        p = R.choice(phones)
        # Clocks that differ by up to three minutes.
        at = minute + (phones.index(p) - 1) * 1.0
        act = R.random()
        here = [s["id"] for s in p.row.get("stops") or []] if not p.row.get("_deleted") else None
        if act < 0.25 and here is not None:
            sid = "s%d" % n
            n += 1
            added.add(sid)
            p.add(max(at, (p.row["updatedAt"] - T) / float(MIN) + 0.01), sid)
        elif act < 0.42 and here and (not p.old or len(here) == 1):
            sid = R.choice(here)
            off.add(sid)
            p.remove(max(at, (p.row["updatedAt"] - T) / float(MIN) + 0.01), sid)
        elif act < 0.55 and here:
            p.edit(max(at, (p.row["updatedAt"] - T) / float(MIN) + 0.01), R.choice(here), schedTime="%02d:00" % R.randrange(24))
        elif p.dirty:
            r = p.send(answer=R.random() < 0.7)
            told += r["refused"]
        elif not p.dirty:
            p.pull()
    for p in phones:
        if p.dirty:
            told += p.send()["refused"]
    for p in phones:
        p.pull()
    want = " ".join(sorted(added - off)) or "gone"
    have = [" ".join(sorted(x.split())) for x in [on(rid)] + [names(p.row) for p in phones]]
    if have != [want] * 5:
        bad.append((seed, want, have, told))
check("every stop added is there, every one taken off is not, on the server and on all four phones", not bad, [len(bad)] + bad[:3])

print()
if FAILS:
    print("RESULT: %d FAILED" % len(FAILS))
    for f in FAILS:
        print("  - " + f)
    sys.exit(1)
print("RESULT: ALL PASS")
