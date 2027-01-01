#!/usr/bin/env python3
"""The crew hazri's rules, called directly: no server, no database (kept_sql aside, in memory).

crew-hazri-contract.md §2-§7, §11 and §12. What this file holds, each because getting it wrong is silent:

  * The night is 06:00 to 06:00 IST, and one set of vectors (hazri_vectors.json, shared with the phone's mirror)
    says how a night is proposed and settled.
  * Who and when are the server's word on every mark.
  * A night that has ended changes only with a reason or through an item that really is on it. Naming a made-up
    item is not a way round that.
  * The send window means the same thing in Python and in SQL.

    python3 test_hazri_rules.py
"""
import copy
import json
import os
import sqlite3
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import hazri_rules as R  # noqa: E402

with open(os.path.join(HERE, "hazri_vectors.json"), encoding="utf-8") as f:
    V = json.load(f)

fails = []


def check(name, ok, detail=""):
    print(("  ok   " if ok else "  FAIL ") + name + ("" if ok else "  %s" % (detail,)))
    if not ok:
        fails.append(name)


def eq(name, got, want):
    check(name, got == want, "wanted %r, got %r" % (want, got))


def case(group, name):
    return next(c for c in V[group] if c["name"] == name)


def proposed(name, inp=None):
    return R.propose_night(copy.deepcopy(inp or case("propose", name)["inp"]))


# ---- 1. the night ----
for c in V["nightOf"]:
    eq("night_of: " + c["name"], R.night_of(c["ms"]), c["want"])
eq("31 Dec starts at 06:00 IST", R.night_start("2026-12-31"), 1798677000000)
eq("31 Dec ends at 06:00 IST on 1 Jan", R.night_end("2026-12-31"), 1798763400000)
eq("1 Jan starts where 31 Dec ends", R.night_start("2027-01-01"), R.night_end("2026-12-31"))
eq("the night of 31 Dec is December's", R.month_of("2026-12-31"), "2026-12")
eq("add_nights crosses the year", R.add_nights("2026-12-31", 1), "2027-01-01")
check("is_day takes a real day only", R.is_day("2028-02-29") and not any(
    R.is_day(v) for v in ("2026-02-30", "2027-02-29", "20261226", "2026-12-26x", None, 20261226)))

# ---- 2. every vector ----
for c in V["seats"]:
    eq("seats: " + c["name"], R.seats_of(c["crew"]), c["want"])


def project(out):
    want = {k: out[k] for k in ("counts", "busCounts", "listSet", "list")}
    want["items"] = [{"id": i["id"], "answers": i["answers"]} for i in out["items"]]
    want["people"] = {c: {k: v for k, v in p.items() if k != "item"} for c, p in out["people"].items()}
    return want


for c in V["propose"]:
    out = proposed(c["name"])
    want = copy.deepcopy(c["want"])
    for p in want["people"].values():
        p.pop("item", None)
    eq("propose: " + c["name"], project(out), want)
    eq("propose, the item each mark comes from: " + c["name"],
       {k: p.get("item") for k, p in out["people"].items()},
       {k: p.get("item") for k, p in c["want"]["people"].items()})
    shuffled = copy.deepcopy(c["inp"])
    for k in ("crew", "buses", "checks", "entries"):
        shuffled[k].reverse()
    eq("propose, rows in another order: " + c["name"], R.propose_night(shuffled), out)

for c in V["settle"]:
    out = R.settle(c["stored"], c["entries"], c["month"], c["now"])
    got = {k: out[k] for k in ("people", "open", "afterClose")}
    got["items"] = [{"id": i["id"], "settled": i["settled"]} for i in out["items"]]
    eq("settle: " + c["name"], got, c["want"])

for c in V["kept"]:
    eq("kept: " + c["name"], R.kept(c["id"], c["now"], c["days"]), c["want"])

# ---- 3. UX §10 ----
out = proposed("Did not come, then On duty over it, then seated: On duty and no item")
check("taken off, then seated: On duty and no item",
      out["people"]["c-arun"]["mark"] == "duty" and out["items"] == [], out)
out = proposed("a seat given to another: the man taken off is Off, the new one On duty")
eq("a seat given to another: the man taken off is Off, resting on nothing",
   out["people"]["c-arun"], {"mark": "off", "rests": "none"})
out = proposed("a third driver is an item, Off proposed")
check("a third driver is over:<id>, Off proposed",
      [i["id"] for i in out["items"]] == ["over:c-dev"] and out["people"]["c-dev"]["mark"] == "off", out)
out = proposed("moved from a held bus to a released one: On duty once, on the released one")
held = next(i for i in out["items"] if i["id"] == "held:b1")
check("moved from a held bus: On duty on the released one, no `two`, and held: does not name him",
      out["people"]["c-arun"] == {"mark": "duty", "busId": "b2", "seat": "d1", "rests": "gate"}
      and not any(i["kind"] == "two" for i in out["items"])
      and not any(e["crewId"] == "c-arun" for a in held["answers"] for e in a["effects"]), out)
out = proposed("two different marks make an item, the one made later first")
eq("two different heads: marks:<id>, the latest made first",
   out["items"][0]["ref"]["entries"], ["hz-2026-12-26-later", "hz-2026-12-26-first"])
eq("two identical heads: no item", proposed("two identical marks are no item")["items"], [])
eq("a clear head is dropped beside another head",
   [e["id"] for e in R.heads([{"id": "a", "mark": "leave", "madeAt": 1}, {"id": "b", "mark": "clear", "madeAt": 2}])],
   ["a"])
eq("a tie in madeAt goes to the one received later, then the higher id",
   [e["id"] for e in R.heads([{"id": "a", "mark": "off", "madeAt": 1, "receivedAt": 2},
                              {"id": "c", "mark": "off", "madeAt": 1, "receivedAt": 2},
                              {"id": "b", "mark": "off", "madeAt": 1, "receivedAt": 3}])], ["b", "c", "a"])

# ---- 4. what an ended night does not read ----
base = case("propose", "a clean night: a gate reading and an end reading, and a spare who is off")["inp"]
end = R.night_end("2026-12-26")
for name, change in (
        ("an entry received at the end", lambda i: i["entries"].append(
            {"id": "hz-2026-12-26-aaaa", "night": "2026-12-26", "crewId": "c-spare", "mark": "leave", "over": [],
             "madeAt": end - 1, "receivedAt": end})),
        ("a list tick at the end", lambda i: i["list"]["buses"].update(b3={"running": True, "at": end})),
        ("an afterClose entry", lambda i: i["entries"].append(
            {"id": "hz-2026-12-26-bbbb", "night": "2026-12-26", "crewId": "c-spare", "mark": "leave", "over": [],
             "madeAt": end - 9, "receivedAt": end - 9, "afterClose": True}))):
    inp = copy.deepcopy(base)
    change(inp)
    eq(name + " changes nothing", proposed("", inp), proposed("", base))

# ---- 5. the entry guard ----
N = "2026-12-26"
START, END = R.night_start(N), R.night_end(N)
EVE, NEXT = START + 14 * 3600000, END + 3 * 3600000
OWNER = {"id": "u-own", "role": "owner", "name": "Test Owner"}
SUP = {"id": "u-sup", "role": "supervisor", "name": "Test Supervisor"}
CREW = {"c-arun": {"id": "c-arun"}, "c-bala": {"id": "c-bala"}, "c-gone": {"id": "c-gone", "_deleted": True}}
STORED = {
    "id": "hn-" + N, "night": N, "entries": [], "list": ["b1"],
    "buses": {"b2": {"checks": [{"id": "g2", "status": "released"}]}, "b3": {"checks": [{"id": "g3", "status": "held"}]}},
    "people": {"c-arun": {"mark": "off", "rests": "none"}, "c-bala": {"mark": "off", "rests": "none"}},
    "items": [
        {"id": "over:c-arun", "kind": "over", "crewId": "c-arun", "ref": {}, "answers": [
            {"effects": [{"crewId": "c-arun", "mark": "off"}]},
            {"effects": [{"crewId": "c-arun", "mark": "duty", "busId": "b1", "seat": "extra"}]}]},
        {"id": "empty:b1", "kind": "empty", "busId": "b1", "ref": {}, "answers": [{"effects": []}, {"choose": "bus"}]},
        {"id": "unset", "kind": "unset", "ref": {}, "answers": [{"effects": []}, {"choose": "buses"}]}]}


def reader(night=STORED, closed=None, first="2026-12-01", entries=()):
    def read(kind, key):
        if kind == "first":
            return first
        if kind == "crew":
            return CREW.get(key)
        if kind == "night":
            return night if key == N else None
        if kind == "month":
            return closed
        return list(entries)
    return read


def entry(made, **kw):
    d = {"id": "hz-%s-wxyz" % N, "night": N, "crewId": "c-arun", "mark": "off", "over": [], "madeAt": made}
    d.update(kw)
    return d


def guard(data, actor=SUP, now=EVE, old=None, rid=None, **kw):
    # the night is stored once it has ended, and not before, unless a case says otherwise
    kw.setdefault("night", STORED if now >= END else None)
    return R.guard_entry(rid or data.get("id"), data, actor, old or {}, reader(**kw), now)


SHAPE = "a hazri mark is not in the shape the app writes"
REASON = "a change to a night that has ended needs a reason"
CLOSED = {"id": "hm-2026-12", "closedAt": END + 3600000}


def refused(name, want, data, **kw):
    eq("refused, " + name, guard(data, **kw), want)


def taken(name, data, **kw):
    eq("accepted, " + name, guard(data, **kw), None)
    return data


refused("a role without the hazri", "role may not write this store", entry(EVE), actor={"id": "u", "role": "office"})
for pre in ("hn-" + N, "hm-2026-12"):
    refused("the owner writing " + pre[:3], "the server writes the stored night and the month",
            entry(EVE, id=pre), actor=OWNER)
stored_one = taken("a first write", entry(EVE))
IMMUTABLE = "a hazri mark cannot be changed or deleted once written"
refused("another payload under one id", IMMUTABLE, entry(EVE, mark="leave"), old=stored_one)
refused("a delete", IMMUTABLE, entry(EVE, _deleted=True), old=stored_one)
again = taken("the same payload again", entry(EVE - 5, reason="  "), old=stored_one, actor=OWNER, now=EVE + 999999)
eq("a retry keeps the first receipt's stamps", {k: again.get(k) for k in R.REPLAY_STAMPED},
   {k: stored_one.get(k) for k in R.REPLAY_STAMPED})
for bad in ("hz-%s-abc" % N, "hz-%s-ab.d" % N, "hz-%s-%s" % (N, "a" * 65), "xx-%s-abcd" % N):
    refused("the id " + bad[:24], "a hazri mark needs an id hz-<night>-<id>", entry(EVE, id=bad))
refused("an id inside that is not the record's", "a hazri mark needs an id hz-<night>-<id>",
        entry(EVE), rid="hz-%s-qqqq" % N)
refused("a night that is not the id's", "a hazri mark needs a night", entry(EVE, night="2026-12-25"))
refused("no real date", "a hazri mark needs a night", entry(EVE, night="2026-02-30", id="hz-2026-02-30-abcd"))
refused("before the first night", "the hazri began on 2026-12-27", entry(EVE), first="2026-12-27")
far = R.add_nights(N, 61)
refused("61 nights ahead", "a hazri mark is for no more than 60 nights ahead",
        entry(EVE, night=far, id="hz-%s-abcd" % far))
ok = R.add_nights(N, 60)
taken("60 nights ahead", entry(EVE, night=ok, id="hz-%s-abcd" % ok, mark="leave", until=ok))
for name, kw in (
        ("a seventh mark", {"mark": "standby"}), ("duty with no bus", {"mark": "duty", "seat": "d1"}),
        ("duty with no seat", {"mark": "duty", "busId": "b1", "seat": "d3"}),
        ("until on a mark that is not Leave", {"until": N}),
        ("until before the night", {"mark": "leave", "until": "2026-12-25"}),
        ("until past 60 nights", {"mark": "leave", "until": far}),
        ("a reason that is not text", {"reason": 3}), ("a reason of 201", {"reason": "x" * 201}),
        ("an item with no answer", {"item": "over:c-arun"}), ("an answer of 2", {"item": "unset", "answer": 2}),
        ("an item of 201", {"item": "x" * 201, "answer": 0}),
        ("buses off the unset item", {"item": "empty:b1", "answer": 1, "buses": []}),
        ("buses on answer 0", {"mark": None, "item": "unset", "answer": 0, "buses": []}),
        ("201 buses", {"mark": None, "item": "unset", "answer": 1, "buses": ["b"] * 201}),
        ("over that is not hz- ids", {"over": ["hn-x"]}), ("over of 51", {"over": ["hz-a"] * 51}),
        ("over missing", {"over": None}), ("nobody and no item", {"crewId": None, "mark": None}),
        ("a mark on nobody", {"crewId": None, "item": "unset", "answer": 0}),
        ("no mark and no item", {"mark": None}), ("madeAt that is not a number", {"madeAt": "now"})):
    refused(name, SHAPE, entry(EVE, **kw))
taken("a reason of 200 once trimmed", entry(EVE, reason="  " + "x" * 200 + "  "))

forged = taken("forged stamps", entry(EVE, by="u-x", byRole="owner", byName="X", receivedAt=1, at=1, late=True,
                                      afterClose=True, madeAtUnverified=True, busId="b1", seat="d1"))
eq("who and when are the server's",
   {k: forged.get(k) for k in ("by", "byRole", "byName", "receivedAt", "at", "late", "afterClose", "madeAtUnverified")},
   {"by": "u-sup", "byRole": "supervisor", "byName": "Test Supervisor", "receivedAt": EVE, "at": START,
    "late": None, "afterClose": None, "madeAtUnverified": None})
eq("busId and seat are nulled on a mark that is not duty", (forged["busId"], forged["seat"]), (None, None))
eq("a madeAt ahead of the server becomes now", taken("a fast phone", entry(EVE + 60000))["madeAt"], EVE)
eq("11 minutes behind is unverified",
   taken("a slow one", entry(EVE - 11 * 60000)).get("madeAtUnverified"), True)
eq("10 minutes behind is not", taken("on the line", entry(EVE - R.TRUST_MS)).get("madeAtUnverified"), None)

PERSON = "a mark names a person in the crew bank"
refused("a man not in the bank", PERSON, entry(EVE, crewId="c-nobody"))
refused("a deleted record", PERSON, entry(EVE, crewId="c-gone"))
taken("clear before the night ends", entry(EVE, mark="clear"))

LATE = {"now": NEXT}
refused("clear after the end", "a night that has ended takes one of the four marks",
        entry(NEXT, mark="clear"), **LATE)
refused("a man not on that night", "he was not on the hazri that night",
        entry(NEXT, crewId="c-new", reason="r"), **LATE)
refused("a supervisor, closed month, made after the close", "this month is closed; only the owner can change it",
        entry(NEXT, reason="r"), closed=CLOSED, **LATE)
shut = taken("a supervisor's mark made before the close", entry(EVE, mark="leave"), closed=CLOSED, **LATE)
eq("it is stored afterClose", shut.get("afterClose"), True)
own = taken("the owner in a closed month, with a reason", entry(NEXT, reason="r"), actor=OWNER, closed=CLOSED, **LATE)
eq("the owner's is not inert", (own.get("afterClose"), own.get("late")), (None, None))
refused("the owner in a closed month with no reason", REASON, entry(NEXT), actor=OWNER, closed=CLOSED, **LATE)

refused("an ended night changed with no reason", REASON, entry(NEXT, mark="absent"), **LATE)
refused("a reason of spaces", REASON, entry(NEXT, mark="absent", reason="   "), **LATE)
BUS = "that bus was not on the night's list or let go at its gate"
for b, want in (("b1", None), ("b2", None), ("b3", BUS), ("b9", BUS)):
    eq("a change to On duty on " + b,
       guard(entry(NEXT, mark="duty", busId=b, seat="d1", reason="r"), **LATE), want)
refused("a change with a reason and no mark", "a night that has ended takes one of the four marks",
        entry(NEXT, mark=None, item="unset", answer=0, reason="r"), **LATE)
taken("a change while the night is not yet stored", entry(NEXT, mark="duty", busId="b9", seat="d1", reason="r"),
      night=None, **LATE)

for name, kw in (
        ("the proposed answer", {"item": "over:c-arun", "answer": 0}),
        ("the other answer", {"mark": "duty", "busId": "b1", "seat": "extra", "item": "over:c-arun", "answer": 1}),
        ("nothing changed", {"mark": None, "crewId": None, "item": "empty:b1", "answer": 0}),
        ("choose a bus", {"mark": "duty", "busId": "b1", "seat": "d2", "item": "empty:b1", "answer": 1}),
        ("choose the buses", {"mark": None, "crewId": None, "item": "unset", "answer": 1, "buses": ["b1"]})):
    made = taken("an answer, " + name, entry(NEXT, **kw), **LATE)
    eq("an answer is not late: " + name, made.get("late"), None)

# An unset night's "choose which ran" writes Off only for a man on duty on a bus asked about that the answer left
# unticked (hazri.js setRan). Off for anybody else is a change, and a change needs a reason (review authorization-1).
UNSET = dict(STORED, list=["b1", "b2"], items=[
    {"id": "unset", "kind": "unset", "ref": {"buses": ["b1", "b2"]}, "answers": [{"effects": []}, {"choose": "buses"}]}],
    people={"c-arun": {"mark": "duty", "busId": "b1", "seat": "d1", "rests": "end"},
            "c-bala": {"mark": "duty", "busId": "b2", "seat": "d1", "rests": "end"}})


def ran(eid, buses, answer=1, received=NEXT - 60000):
    return {"id": "hz-%s-%s" % (N, eid), "night": N, "crewId": None, "mark": None, "item": "unset", "answer": answer,
            "buses": buses, "over": [], "madeAt": received, "receivedAt": received}


OFF = {"item": "unset", "answer": 1}
made = taken("Off for a man whose bus the answer left unticked", entry(NEXT, **OFF), night=UNSET,
             entries=[ran("ran1", ["b2"])], **LATE)
eq("an answer is not late: off with the buses", made.get("late"), None)
for name, kw in (
        ("nobody chose which ran", {}),
        ("the answer was that all ran", {"entries": [ran("all0", None, answer=0)]}),
        ("his bus was ticked as having run", {"entries": [ran("ran1", ["b1", "b2"])]}),
        ("the answer chosen last ticked his bus", {"entries": [ran("ran1", ["b2"]), ran("ran2", ["b1", "b2"],
                                                                                        received=NEXT - 1000)]})):
    refused("Off with the buses, " + name, REASON, entry(NEXT, **OFF), night=UNSET, **dict(LATE, **kw))
refused("Off with the buses for a man on a bus nobody was asked about", REASON,
        entry(NEXT, **OFF), night=dict(UNSET, people=dict(UNSET["people"], **{
            "c-arun": {"mark": "duty", "busId": "b9", "seat": "d1", "rests": "mark"}})),
        entries=[ran("ran1", [])], **LATE)
for name, kw in (
        ("an item not on the night", {"mark": "absent", "item": "over:c-bala", "answer": 0}),
        ("an answer that does not fit", {"mark": "absent", "item": "over:c-arun", "answer": 0}),
        ("another man's nothing", {"mark": None, "crewId": "c-bala", "item": "over:c-arun", "answer": 0}),
        ("another bus", {"mark": "duty", "busId": "b2", "seat": "d1", "item": "empty:b1", "answer": 1}),
        ("an extra seat on an empty bus", {"mark": "duty", "busId": "b1", "seat": "extra", "item": "empty:b1",
                                           "answer": 1})):
    refused("the fake item, " + name, REASON, entry(NEXT, **kw), **LATE)
    slow = taken("the same made in time, " + name, entry(EVE, **kw), **LATE)
    eq("it is stored late: " + name, slow.get("late"), True)
eq("a slow mark made in time is late",
   taken("slow", entry(EVE, mark="absent"), **LATE).get("late"), True)
# Another container, its clock a moment ahead, has stored the night already: by this one's clock it is 05:59:59.999.
# The stored night does not have the mark, so it is late, not lost (review the-data-4).
eq("a mark that lands after the night was stored, a millisecond before the end here, is late",
   taken("after another container stored it", entry(END - 1, mark="absent"), now=END - 1, night=STORED).get("late"),
   True)
refused("clear, then, as after the end", "a night that has ended takes one of the four marks",
        entry(END - 1, mark="clear"), now=END - 1, night=STORED)
eq("before the night is stored, the same mark is an ordinary one",
   taken("not yet stored", entry(END - 1, mark="absent"), now=END - 1, night=None).get("late"), None)
# settled items still take the same answer: two phones may answer one item
first = taken("the first phone", entry(NEXT, id="hz-%s-one1" % N, item="over:c-arun", answer=0), **LATE)
taken("the second phone, the item already settled", entry(NEXT, item="over:c-arun", answer=0), entries=[first], **LATE)

# A late mark taken by the man who made it (contract 5 #15a, the owner's decision of 28 Dec 2026). Without a reason
# his own word would be approved by himself: a mark made after the end with an earlier madeAt, then taken.
OWN = "taking a late mark you made yourself needs a reason"
CM = {"id": "u-cm", "role": "crewmanager", "name": "Test Crew Manager"}


def late_mark(eid, by, **kw):
    """A mark made before the end that reached the server after it, as the guard stored it, `by` its maker."""
    e = dict({"id": "hz-%s-%s" % (N, eid), "night": N, "crewId": "c-arun", "mark": "absent", "over": [],
              "madeAt": END - 60000, "receivedAt": NEXT - 60000, "late": True, "by": by}, **kw)
    return {k: v for k, v in e.items() if v is not None}


def take(e, answer=1, **kw):
    """What the page writes for e's late: item: answer 1, its effect; answer 0 ("Leave it as stored"), mark null."""
    said = {"mark": None} if answer == 0 else {k: e.get(k) for k in ("mark", "busId", "seat")}
    return entry(NEXT, **dict(said, crewId=e["crewId"], item="late:" + e["id"], answer=answer, **kw))


by_sup, by_cm, by_owner = late_mark("lsup", "u-sup"), late_mark("lcm1", "u-cm"), late_mark("lown", "u-own")
for who, e in ((SUP, by_sup), (CM, by_cm)):
    role = who["role"]
    refused("a %s takes his own late mark with no reason" % role, OWN, take(e), actor=who, entries=[e], **LATE)
    made = taken("a %s takes his own late mark with a reason" % role, take(e, reason="saw him at the gate"),
                 actor=who, entries=[e], **LATE)
    eq("it is a change, not late: the %s's" % role, (made.get("late"), made.get("reason")),
       (None, "saw him at the gate"))
    taken("a %s keeps the stored mark over his own late mark, no reason" % role, take(e, 0), actor=who, entries=[e],
          **LATE)
    taken("a %s keeps it by writing the stored mark, as the item's answer 0 says, no reason" % role,
          take(e, 0, mark="off"), actor=who, entries=[e], **LATE)
taken("a supervisor takes the crew manager's late mark with no reason", take(by_cm), actor=SUP, entries=[by_cm], **LATE)
taken("a crew manager takes the supervisor's late mark with no reason", take(by_sup), actor=CM, entries=[by_sup],
      **LATE)
taken("the owner takes his own late mark with no reason", take(by_owner), actor=OWNER, entries=[by_owner], **LATE)
nobody = late_mark("lnob", None)
refused("a late mark with no by cannot be shown to be another's, and counts as his own", OWN, take(nobody),
        entries=[nobody], **LATE)
taken("...and the owner takes that one with no reason", take(nobody), actor=OWNER, entries=[nobody], **LATE)
refused("his own take made out to be from before the end is refused, not stored as another late mark", OWN,
        dict(take(by_sup), madeAt=EVE), entries=[by_sup], **LATE)
on_held = late_mark("lb3s", "u-sup", mark="duty", busId="b3", seat="d1")
refused("his own late On duty on a bus held at its gate, with a reason, meets the change's bus check", BUS,
        take(on_held, reason="r"), entries=[on_held], **LATE)
gone_by = late_mark("lacl", "u-sup", late=None, afterClose=True)
refused("in a closed month his own take of an afterClose mark is the close's to refuse, as before",
        "this month is closed; only the owner can change it", take(gone_by), entries=[gone_by], closed=CLOSED, **LATE)
taken("...and the owner takes it with no reason", take(gone_by), actor=OWNER, entries=[gone_by], closed=CLOSED, **LATE)

got = {v for v in R.REFUSALS.values()}
eq("§5 has these sentences and no others", sorted(got), sorted([
    "role may not write this store", "the server writes the stored night and the month",
    IMMUTABLE, "a hazri mark needs an id hz-<night>-<id>", "a hazri mark needs a night", "the hazri began on %s",
    "a hazri mark is for no more than 60 nights ahead", SHAPE, PERSON,
    "a night that has ended takes one of the four marks", "he was not on the hazri that night",
    "this month is closed; only the owner can change it", BUS, REASON, OWN]))

# ---- 6. the send window ----
eq("history_days", [R.history_days(v) for v in (None, "", "x", "10", "62", "365")], [70, 70, 70, 62, 62, 365])
ids = []
for k in range(366):
    d = R.add_nights("2026-01-01", k)
    ids += ["hz-%s-abcd" % d, "hn-%s" % d]
ids += ["hm-%d-%02d" % (y, m) for y in (2025, 2026) for m in range(1, 13)]
db = sqlite3.connect(":memory:")
db.execute("CREATE TABLE records(store TEXT, id TEXT)")
db.executemany("INSERT INTO records VALUES('hazri',?)", [(i,) for i in ids])
db.execute("INSERT INTO records VALUES('fuel','old')")
check("the sweep is at least 500 ids", len(ids) >= 500, len(ids))

# What contract 5 #15 says of Off through "which ran": for a round after _left_unticked it still said anybody on the roster.
with open(os.path.join(HERE, "docs", "v2", "plan", "crew-hazri-contract.md"), encoding="utf-8") as f:
    section5 = f.read().split("\n## 5. ")[1].split("\n## 6. ")[0]
row15 = next((ln for ln in section5.splitlines() if ln.startswith("| 15 |")), "")
check("contract 5 #15: Off through choose buses fits only a bus the latest answer left unticked",
      "left unticked" in row15 and "`mark: \"off\"` with a person on the roster" not in row15, row15)
# "Contract §5, word for word" (REFUSALS): a phone shows these to the person, so a new one is in the contract too.
for k, v in sorted(R.REFUSALS.items()):
    said = v % "<first night>" if k == "first" else v
    check("contract 5 has this refusal word for word: " + k, "`%s`" % said in section5, said)
row15a = next((ln for ln in section5.splitlines() if ln.startswith("| 15a |")), "")
check("contract 5 #15a: taking one's own late mark needs a reason, judged by the entry's by",
      "`late:`" in row15a and "`by`" in row15a and "`%s`" % OWN in row15a, row15a)
for now in (R.night_start("2026-03-01") - 1, R.night_start("2026-03-01"), EVE, R.night_end("2026-12-31") + 5):
    for days in (62, 70, 200):
        frag, params = R.kept_sql(now, days)
        rows = {r[0] for r in db.execute("SELECT id FROM records WHERE " + frag, params)}
        want = {i for i in ids if R.kept(i, now, days)} | {"old"}
        check("kept_sql is kept, at %s for %d days" % (R.night_of(now), days), rows == want,
              sorted(rows ^ want)[:5])

print("%d failed" % len(fails) if fails else "all passed")
sys.exit(1 if fails else 0)
