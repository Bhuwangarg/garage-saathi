#!/usr/bin/env python3
"""A record sent again because its answer never arrived is taken as the write that already landed.

On a weak signal the answer to a push can be lost after the server has stored it, and the phone, which cannot
tell, sends the same push again: the same data, updatedAt, base and touched, byte for byte. push() meant to take
that as the same write and compared the two records field by field, which holds for a record stored as it was sent
and not for one the server writes into as it lands. Who ran a gate check, when it went to the office, who decided
and when: the phone never had them, so every step of a gate check was refused although it had landed ("who did the
check, when and the selfie cannot be changed", for one just started), and the person at the bus was told the
server had not accepted it. A driver's sending counted its failed item as failed before; a hold was undone by the
sending it answered, sent once more; and an edit made on an old copy was stored again under a new stamp. Contract
2.2 and 4.7.

What must hold, for one save of every store a phone writes, by every role that writes it, with every step a guard
judges, sent as v1 and older phones send it (no base, no touched) and as Next does:
  - the first push lands, and the same push again is answered applied for every record, none refused;
  - the second changes nothing: no record's data, stamp or rev, no new record, no second alert to the office;
  - the same from a phone whose clock is an hour ahead;
  - the sending of a gate check, sent again after the office decided on it, is answered applied and the decision
    stands, the office not told twice;
  - what is not the same write is judged as ever: another driver, bus, selfie, start, item, reason or verdict, the
    same bytes from somebody else's phone, or anybody else's write in between;
  - a change the server undoes still comes back to its author under a later stamp, whatever their clock says: only
    a phone that has not seen the stored row may be answered without one.

One thing it leaves: a write without base and touched, made on an old copy, that the merge (4.4) completed from
the stored row. Nothing in it says the phone has not seen the row since, so it is applied again: the same record,
a later stamp.

Drives push() against a throwaway SQLite file. test_pg_live.py runs the main cases on Postgres.

    /usr/bin/python3 test_sent_again.py
"""
import json
import os
import sys
import tempfile
import time

os.environ["DB_PATH"] = tempfile.mktemp(suffix=".db")
os.environ.pop("ENABLE_DEMO_SEED", None)
for _k in ("DATABASE_URL", "TURSO_URL", "TURSO_DATABASE_URL"):
    os.environ.pop(_k, None)
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import hazri_rules  # noqa: E402
import sync_server as S  # noqa: E402

FAILS = []
OWNER = {"id": "u-own", "role": "owner"}
SUP = {"id": "u-sup", "role": "supervisor"}
SUP2 = {"id": "u-sup2", "role": "supervisor"}
STORE = {"id": "u-st", "role": "store"}
MECH = {"id": "u-m1", "role": "mechanic"}
CM = {"id": "u-cm", "role": "crewmanager"}
OFFICE = {"id": "u-off", "role": "office"}
HOUR = 3600000
COVERED = set()          # (store, role) of every save below that was sent twice
ALERTS = []              # the gate checks the office was alerted to
S._gate_alert = lambda check_: ALERTS.append(check_["id"])
LATER = [0]              # how far the server's clock has moved on: a push takes a moment to arrive, and a phone tries
_clock = S.now_ms        # again some seconds later; in one millisecond a record dated again would look unchanged
S.now_ms = lambda: _clock() + LATER[0]


def check(label, cond, detail=""):
    print("  %s  %s" % ("ok " if cond else "FAIL", label))
    if not cond:
        if detail:
            print("        " + detail)
        FAILS.append(label)


_last = [0]


def stamp(above=0):
    """A device's clock at the moment it saves: never behind the server's, nor the row it edits, a little later
    each time."""
    _last[0] = max(_last[0] + 1, S.now_ms(), above + 1)
    return _last[0]


def row(store, rid):
    """(data, stamp) of a stored record, or ({}, 0)."""
    c = S.db()
    try:
        got = c.execute("SELECT data, updatedAt FROM records WHERE store=? AND id=?", (store, rid)).fetchone()
    finally:
        c.close()
    return (json.loads(got[0]), got[1]) if got else ({}, 0)


def everything():
    """Every record as it is stored: data, stamp and rev."""
    c = S.db()
    try:
        return {(s, i): (d, u, r) for s, i, d, u, r in
                c.execute("SELECT store, id, data, updatedAt, rev FROM records").fetchall()}
    finally:
        c.close()


def changed(copy, sent):
    """`touched` as the phone works it out: every top-level field where what it sends differs from its copy."""
    gone = object()
    return sorted(k for k in set(copy) | set(sent)
                  if k not in S._META and copy.get(k, gone) != sent.get(k, gone))


def reasons(r):
    return [x.get("reason") for x in r["refused"]]


class Phone:
    """What one kind of client sends: Next, which says what its change touched (`pair`), or v1 and older phones."""

    def __init__(self, pair):
        self.pair, self.x = pair, "n" if pair else "o"

    def wire(self, *writes, **kw):
        """The bytes of one push: for each (store, record[, the copy it was made from, that copy's stamp]) what this
        phone sends. The copy is the stored row unless one is given."""
        out = []
        for w in writes:
            store, rec = w[0], w[1]
            rid = rec["key"] if store == "meta" else rec["id"]
            copy, base = w[2:] if len(w) > 2 else row(store, rid)
            upd = kw.get("upd") or stamp(base)
            r = {"store": store, "id": rid, "data": dict(rec, updatedAt=upd), "updatedAt": upd}
            if self.pair and store in S._PAIRED_STORES:
                r.update(base=base, touched=changed(copy, rec))
            out.append(r)
        return json.dumps(out)

    def lands(self, actor, *writes, **kw):
        """One save that has to land; returns its bytes."""
        wire = self.wire(*writes, **kw)
        LATER[0] += 400
        r = S.push(json.loads(wire), actor)
        if r["refused"] or r["applied"] != len(writes):
            raise AssertionError("setting the scene: %s" % r)
        return wire

    def twice(self, label, actor, *writes, **kw):
        """One save, sent and then sent again byte for byte. Returns its bytes, or None when it did not land."""
        wire = self.wire(*writes, **kw)
        n = len(writes)
        for w in writes:
            COVERED.add((w[0], actor["role"]))
        LATER[0] += 400
        first = S.push(json.loads(wire), actor)
        if first["refused"] or first["applied"] != n:
            check(label, False, "the first push did not land: %s" % first)
            return None
        same(label, actor, wire)
        return wire


def same(label, actor, wire):
    """The bytes in `wire`, which have landed, arrive again on the phone's next try: applied, none refused, nothing
    changed."""
    before, told = everything(), len(ALERTS)
    LATER[0] += 20000
    r = S.push(json.loads(wire), actor)
    after = everything()
    moved = ["%s/%s: %s" % (k[0], k[1], difference(before.get(k), after[k]))
             for k in sorted(after) if after[k] != before.get(k)
             # The server's own: a crew hazri night that ended between the two sendings, on this suite's clock, is
             # stored by the second (sync_server._hazri_close). No phone's sending wrote it.
             and not (k[0] == "hazri" and k[1].startswith("hn-"))]
    if len(ALERTS) != told:
        moved.append("the office was alerted again")
    check(label, r["applied"] == len(json.loads(wire)) and not r["refused"] and not moved,
          "%s%s" % ("refused: %s; " % reasons(r) if r["refused"] else "", "; ".join(moved)))


def difference(was, now):
    if was is None:
        return "a new record"
    a, b = json.loads(was[0]), json.loads(now[0])
    fields = ["%s %s -> %s" % (k, json.dumps(a.get(k)), json.dumps(b.get(k))) for k in sorted(set(a) | set(b))
              if k not in S._META and a.get(k) != b.get(k)]
    return ", ".join(fields)[:300] or "stored again under a later stamp"


def judged(label, actor, wire, want):
    """The bytes in `wire` are not the write that landed: refused with `want`, and nothing changed."""
    before = everything()
    r = S.push(json.loads(wire), actor)
    check(label, reasons(r) == [want] and everything() == before, str(r))


def said(wire, **change):
    """The same push with `change` made to its one record: named too, where the push names what it touched."""
    r = json.loads(wire)
    r[0]["data"].update(change)
    if "touched" in r[0]:
        r[0]["touched"] = sorted(set(r[0]["touched"]) | set(change))
    return json.dumps(r)


S.bootstrap()
DAY = "2026-12-21"
ALL = {k: ({"ok": True, "photo": "/uploads/%s.jpg" % k} if ph else {"ok": True}) for k, ph in S.GATE_ITEMS}
AC_FAILED = dict(ALL, ac={"ok": False, "note": "not cold", "photo": ""})
TYRES_FAILED = dict(ALL, tyres={"ok": False, "note": "rear left worn to the wire", "photo": ""})


def scenes(p):
    x = p.x
    DRV, CON = {"id": "u-drv-" + x, "role": "driver"}, {"id": "u-con-" + x, "role": "conductor"}
    b1, b2, b3 = "b1-" + x, "b2-" + x, "b3-" + x
    d1, d2, own, con = "d-1-" + x, "d-2-" + x, "d-own-" + x, "d-con-" + x

    def cur(store, rid, **change):
        """The latest copy of a record, with `change` made to it: what a phone that has pulled writes."""
        return dict(row(store, rid)[0], **change)

    def crew(rid, name, bus, **kw):
        """A crew record as Next's joinerRecord makes it."""
        t = stamp()
        return dict({"id": rid, "name": name, "crewRole": "driver", "phone": "9800000001", "altPhone": "",
                     "license": "UP65 20110012345", "busId": bus, "driverSlot": 1 if bus else None, "userId": None,
                     "status": "active", "joinedAt": t, "dob": None, "address": "", "bloodGroup": "",
                     "tripsLogged": 0, "salaryMonthly": 0, "photo": "", "source": "v2-people", "createdAt": t,
                     "docs": {"license": {"number": "UP65 20110012345", "at": t, "by": CM["id"], "expiry": None}}},
                    **kw)

    print(" Buses, crew records and logins")
    for who, bus, reg in ((OWNER, b1, "UP65AB1234"), (SUP, b2, "UP65AB1235"), (OWNER, b3, "UP65AB1236")):
        p.twice("the %s adds a bus" % who["role"], who, ("buses", {
            "id": bus, "regNo": reg + x, "company": "Volvo", "model": "B11R", "chassis": "CH-" + reg,
            "engine": "EN-" + reg, "odometer": 412000, "lastServiceOdo": 400000, "conductor": "", "docs": [],
            "photos": [], "createdAt": stamp()}))
    p.twice("the supervisor writes a higher reading and adds a paper", SUP, ("buses", cur(
        "buses", b1, odometer=412600, odometerAt=stamp(), docs=[{"type": "insurance", "number": "OG-26-1",
                                                                 "expiry": stamp() + 90 * 24 * HOUR}])))
    for who, rid, name, bus in ((CM, d1, "Kesar Singh", b1), (SUP, d2, "Ramesh Yadav", b2), (OWNER, own, "Own Driver", b3)):
        p.twice("the %s makes a crew record" % who["role"], who, ("drivers", crew(rid, name, bus)))
    p.lands(CM, ("drivers", crew(con, "Con Ductor", b3, crewRole="conductor", driverSlot=None, license="", docs={})))
    unlinked = row("drivers", own)
    for who, login, rid in ((SUP, DRV, own), (OWNER, CON, con)):
        p.twice("the %s makes a login's roster record and links the crew record to it" % who["role"], who,
                ("users", {"id": login["id"], "name": row("drivers", rid)[0]["name"], "role": login["role"]}),
                ("drivers", cur("drivers", rid, userId=login["id"])))
    p.twice("the supervisor renames a driver's login", SUP, ("users", cur("users", DRV["id"], name="Own Driver Singh")))
    p.twice("the crew manager edits a phone number on a copy from before the link", CM,
            ("drivers", dict(unlinked[0], phone="9800000099")) + unlinked)

    def moved(rid, bus, slot, reason):
        d = row("drivers", rid)[0]
        return ("dutylog", {"id": "dl-%s-%s-%s" % (rid, bus, reason), "crewId": rid, "crewName": d["name"],
                            "role": "driver", "busId": bus, "regNo": bus or "", "slot": slot, "at": stamp(),
                            "reason": reason})
    for who, bus, slot in ((CM, b2, 2), (SUP, b3, 2), (OWNER, b1, 1)):
        p.twice("the %s moves a driver to another bus" % who["role"], who,
                ("drivers", cur("drivers", d1, busId=bus, driverSlot=slot)), moved(d1, bus, slot, "assign"))
    left = dict(status="left", leftAt=stamp(), leftReasonKey="village", leftNote="", leftReason="Went to village",
                rehire="yes", busId=None, driverSlot=None)
    back = dict(status="active", leftAt=None, leftReasonKey=None, leftNote="", leftReason="", rehire=None,
                archivedAt=None)
    p.twice("the crew manager marks a driver left", CM, ("drivers", cur("drivers", d2, **left)),
            moved(d2, None, None, "left"))
    p.twice("the supervisor takes them back", SUP, ("drivers", cur("drivers", d2, rejoinedAt=stamp(), **back)))
    p.twice("the owner archives them", OWNER, ("drivers", cur("drivers", d2, status="archived", archivedAt=stamp())))
    p.twice("the crew manager brings them back onto a bus", CM, ("drivers", cur(
        "drivers", d2, rejoinedAt=stamp(), busId=b2, driverSlot=1, **back)))

    print(" The night list and a gate check, each step")
    night = "nl-2026-12-%s" % ("21" if p.pair else "20")
    board = p.twice("the crew manager says three buses run tonight", CM, ("nightlist", {
        "id": night, "date": night[3:], "createdAt": stamp(),
        "buses": {b: {"running": True} for b in (b1, b2, b3)}}))
    for word, buses, why in (("a bus neither running nor not", {b1: None}, "each bus on a night is running or not"),
                             ("a list for its buses", [b1], "a night's buses must be an object")):
        judged("the same board with %s: refused" % word, CM, said(board, buses=buses), why)
    for word, change in (("one bus not running", {b1: {"running": False}}), ("one bus more", {"b4-" + x: {"running": True}})):
        p_buses = dict(json.loads(board)[0]["data"]["buses"], **change)
        r = S.push(json.loads(said(board, buses=p_buses)), CM)
        got = {b: e["running"] for b, e in row("nightlist", night)[0]["buses"].items()}
        check("the same board with %s, stamped as the first was: a change, and it lands" % word, r["applied"] == 1
              and all(got[b] == e["running"] for b, e in p_buses.items()), "%s %s" % (r, got))
    before, _ = row("nightlist", night)
    judged("the same board as if made at another time, nothing else new: refused as stale", CM, said(
        board, createdAt=1, buses=before["buses"]), "stale")

    def tick(bus, on):
        rec = cur("nightlist", night)
        return ("nightlist", dict(rec, buses=dict(rec["buses"], **{bus: {"running": on}})))
    p.twice("the supervisor says one of them does not", SUP, tick(b2, False))
    p.twice("the owner says it does after all", OWNER, tick(b2, True))
    seen = cur("nightlist", night)
    p.lands(SUP, tick("b9-" + x, True))
    p.twice("the crew manager ticks a bus on a board from before another was added", CM, (
        "nightlist", dict(seen, buses=dict(seen["buses"], **{"b8-" + x: {"running": True}}))))

    def started(rid, bus, driver, name, **kw):
        """A gate check as both apps start it: no userId, which the server stamps from the token."""
        at = stamp()
        return dict({"id": rid, "busId": bus, "regNo": bus, "driverId": driver, "driverName": name, "startedAt": at,
                     "date": DAY, "selfie": "/uploads/selfie.jpg", "faceVerified": False, "lat": None, "lng": None,
                     "onDutyBoard": True, "status": "open", "items": {}}, **kw)

    def step(rid, **change):
        return ("gatechecks", cur("gatechecks", rid, **change))

    def hold(reason, by=None):
        # v1 sends who and when beside the reason, Next the reason alone; the server writes its own over both.
        return {"reason": reason} if p.pair else {"reason": reason, "by": by, "at": stamp()}
    runs = (("supervisor", SUP, b1, d1, "Kesar Singh"), ("driver", DRV, b3, own, "Own Driver"))
    for who, filler, bus, driver, name in runs:
        a, b, c = "gc-a-%s-%s" % (who, x), "gc-b-%s-%s" % (who, x), "gc-c-%s-%s" % (who, x)
        p.twice("the %s starts a check" % who, filler, ("gatechecks", started(a, bus, driver, name)))
        p.twice("the %s passes an item" % who, filler, step(a, items={"ac": ALL["ac"]}))
        p.twice("the %s answers every item, the AC failed" % who, filler, step(a, items=AC_FAILED))
        p.twice("the %s sends it to the office" % who, filler, step(a, status="awaiting"))
        p.twice("the owner holds it", OWNER, step(a, status="held", decision=hold("AC first", OWNER["id"])))
        p.twice("the %s opens it again after the hold (v1)" % who, filler, step(a, status="open"))
        p.twice("the %s re-checks, a tyre failed now, and sends it again" % who, filler, step(
            a, status="awaiting", items=TYRES_FAILED))
        p.twice("another supervisor lets it go", SUP2, step(a, status="approved", decision=hold("tyre changed", SUP2["id"])))
        p.lands(filler, ("gatechecks", started(b, bus, driver, name)))
        p.lands(filler, step(b, items=ALL))
        p.twice("the %s releases a bus whose every item passed" % who, filler, step(
            b, status="released", **({} if p.pair else {"releasedAt": stamp()})))
        p.lands(filler, ("gatechecks", started(c, bus, driver, name)))
        p.lands(filler, step(c, items=AC_FAILED))
        p.lands(filler, step(c, status="awaiting"))
        p.lands(OWNER, step(c, status="held", decision=hold("AC first")))
        p.twice("the %s re-checks a held bus and releases it in one save" % who, filler, step(
            c, status="released", items=ALL))
        # The phone still holds the check it made, its start not pulled back: no userId, and Next names every field.
        g = "gc-one-%s-%s" % (who, x)
        first = started(g, bus, driver, name)
        p.lands(filler, ("gatechecks", first))
        p.twice("the %s passes the first item before the phone has pulled the start back" % who, filler, (
            "gatechecks", dict(first, items={"ac": ALL["ac"]}), {}, 0))
        wire = p.twice("  ...answers the rest and sends it, in one save", filler, (
            "gatechecks", dict(first, items=AC_FAILED, status="awaiting"), {}, 0))
        if wire:
            p.lands(OWNER, step(g, status="held", decision=hold("AC first", OWNER["id"])))
            same("  ...and that save again after the owner held it: the hold stands", filler, wire)
    # The crew manager renamed the driver after this phone last pulled: the server writes the crew record's name.
    p.twice("the supervisor starts a check with the driver's old name", SUP, (
        "gatechecks", started("gc-name-" + x, b1, d1, "Kesar")))
    p.twice("the owner starts a check", OWNER, ("gatechecks", started("gc-own-" + x, b1, d1, "Kesar Singh")))
    p.twice("the owner passes every item", OWNER, step("gc-own-" + x, items=ALL))

    print(" A job card, each step, and the store")
    j, part = "j-1-" + x, "p-1-" + x
    p.twice("the supervisor opens a job card", SUP, ("jobcards", {
        "id": j, "busId": b1, "problem": "AC not cooling", "priority": "medium", "status": "open",
        "reportedBy": SUP["id"], "assignedTo": MECH["id"], "assignees": [{"userId": MECH["id"], "task": ""}],
        "enterAt": None, "startAt": None, "completeAt": None, "outAt": None, "odometer": 412600,
        "beforePhotos": ["/uploads/b.jpg"], "afterPhotos": [], "partsUsed": [], "partRequests": [],
        "coreReturns": [], "externalVendor": "", "externalCost": 0, "closedAt": None, "closedBy": None,
        "verifiedBy": None, "verifiedAt": None, "createdAt": stamp()}))
    p.twice("the mechanic starts, and writes a note", MECH, ("jobcards", cur(
        "jobcards", j, status="in-progress", startAt=stamp(), notes="compressor clutch gone")))
    p.twice("the mechanic asks for a part", MECH, ("jobcards", cur("jobcards", j, partRequests=[
        {"id": "pr-1", "partId": part, "partName": "Clutch", "qty": 1, "status": "requested", "by": MECH["id"],
         "at": stamp()}])))
    p.twice("the supervisor gives it to another mechanic", SUP, ("jobcards", cur(
        "jobcards", j, assignedTo="u-m2", assignees=[{"userId": "u-m2", "task": ""}])))
    for who, rid in ((STORE, part), (SUP, "p-2-" + x), (OWNER, "p-3-" + x)):
        p.twice("the %s adds a part to the store" % who["role"], who, ("parts", {
            "id": rid, "name": "Clutch " + rid, "partNo": "CL-9", "unit": "pc", "qty": 6, "min": 1, "cost": 2400,
            "category": "AC", "createdAt": stamp()}))

    def issue(who, rid):
        t = stamp()
        c = cur("jobcards", j)
        return (("ledger", {"id": "l-%s-%s" % (who["role"], x), "partId": rid, "type": "out", "qty": 1, "jobId": j,
                            "reason": "Issued to job", "reused": False, "unitCost": 2400, "by": who["id"], "at": t}),
                ("parts", cur("parts", rid, qty=row("parts", rid)[0]["qty"] - 1)),
                ("jobcards", dict(c, partsUsed=c["partsUsed"] + [{"partId": rid, "qty": 1, "cost": 2400, "reused": False}],
                                  partRequests=[dict(q, status="fulfilled", fulfilledBy=who["id"], fulfilledAt=t)
                                                if q["partId"] == rid else q for q in c["partRequests"]])))
    for who, rid in ((STORE, part), (SUP, "p-2-" + x), (OWNER, "p-3-" + x)):
        p.twice("the %s issues a part to it: the ledger, the shelf and the card" % who["role"], who, *issue(who, rid))
    p.twice("the supervisor sends it to an outside vendor", SUP, ("jobcards", cur(
        "jobcards", j, outside=True, externalVendor="Sharma AC Works", outsideCity="Varanasi", enterAt=stamp())))
    # Who closed it is left to the server by Next and sent by v1. Both send who signed it off and when, and the server
    # writes its own over them, so a phone that sends neither has made the same sign-off.
    p.twice("the supervisor closes it on the vendor's bill", SUP, ("jobcards", cur(
        "jobcards", j, status="done", closedAt=stamp(), billPhotos=["/uploads/bill.jpg"], externalCost=5200,
        **({"_closedHere": SUP["id"]} if p.pair else {"closedBy": SUP["id"]}))))
    p.twice("the owner sends it back to be done again", OWNER, ("jobcards", cur(
        "jobcards", j, status="in-progress", closedAt=None, reworkCount=1)))
    p.twice("the supervisor closes it again", SUP, ("jobcards", cur("jobcards", j, status="done", closedAt=stamp())))
    p.twice("the owner signs it off", OWNER, ("jobcards", cur(
        "jobcards", j, status="verified", verifiedBy=OWNER["id"], verifiedAt=stamp())))
    p.twice("the store issues a part to it, signed off", STORE, *(lambda w: (
        dict_id(w[0], "l-after-" + x), w[1], w[2]))(issue(STORE, part)))
    p.twice("the owner opens the signed-off card again", OWNER, ("jobcards", cur(
        "jobcards", j, status="in-progress", closedAt=None, reworkCount=2)))
    p.lands(SUP, ("jobcards", cur("jobcards", j, status="done", closedAt=stamp())))
    p.twice("another supervisor signs it off, who and when left to the server", SUP2, ("jobcards", cur(
        "jobcards", j, status="verified")))
    p.twice("the owner deletes it", OWNER, ("jobcards", cur("jobcards", j, _deleted=True)))
    for who in (STORE, SUP, OWNER):
        t = stamp()
        n = who["role"] + "-" + x
        p.twice("the %s enters a supplier's bill, a new vendor on it" % who["role"], who,
                ("vendors", {"id": "vend-" + n, "name": "Gupta Auto", "category": "", "isRepairVendor": False, "phone": "",
                             "email": "", "gstin": "", "city": "", "notes": "", "createdAt": t}),
                ("purchases", {"id": "pur-" + n, "supplier": "Gupta Auto", "vendorId": "vend-" + n, "billNo": "77",
                               "billPhoto": "/uploads/p.jpg", "amount": 4800, "items": "2 x Clutch",
                               "lines": [{"partId": part, "qty": 2, "cost": 2400}], "paymentStatus": "pending",
                               "paidAt": None, "paidBy": None, "at": t, "by": who["id"]}),
                ("parts", cur("parts", part, qty=row("parts", part)[0]["qty"] + 2)),
                ("ledger", {"id": "l-in-" + n, "partId": part, "type": "in", "qty": 2, "jobId": None, "reason": "Purchase",
                            "unitCost": 2400, "by": who["id"], "at": t}))
        if who is not STORE:                # the owner and the supervisors only (22 Dec)
            p.twice("the %s marks it paid" % who["role"], who, ("purchases", cur(
                "purchases", "pur-" + n, paymentStatus="paid", paidAt=stamp(), paidBy=who["id"])))
        q = row("parts", part)[0]["qty"]
        p.twice("the %s counts the shelf, one short" % who["role"], who,
                ("audits", {"id": "au-" + n, "at": t, "by": who["id"], "mode": "full", "shrinkValue": 2400, "foundValue": 0,
                            "lines": [{"partId": part, "system": q, "counted": q - 1, "variance": -1, "value": -2400}]}),
                ("parts", cur("parts", part, qty=q - 1)),
                ("ledger", {"id": "l-au-" + n, "partId": part, "type": "out", "qty": 1, "jobId": None, "unitCost": 2400,
                            "reason": "Audit shortfall (shrinkage)", "by": who["id"], "at": t}))

    print(" Pieces and gate passes, diesel and AdBlue")
    for who in (CM, STORE, SUP, OWNER):
        n = who["role"] + "-" + x
        rid, t = "cmp-" + n, stamp()
        p.twice("the %s fits a new tyre" % who["role"], who, ("components", {
            "id": rid, "kind": "tyre", "label": "Tyre FL", "serial": "MRF-" + n, "partId": None, "partExtId": "",
            "busId": b1, "position": "FL", "state": "in-service", "installedAt": t, "installedOdo": 412600,
            "lifeKm": 60000, "maxRefurb": 2, "lifeMonths": 0, "refurbCount": 0, "cost": 21500, "boughtAt": t,
            "warrantyMonths": 0, "createdAt": t,
            "history": [{"type": "install", "at": t, "odo": 412600, "busId": b1, "position": "FL", "note": "Fitted"}]}))

        def moved_piece(entry, **change):
            c = cur("components", rid)
            return ("components", dict(c, history=c["history"] + [dict(entry, at=stamp(), busId=b1, position="FL")], **change))
        p.twice("the %s takes it off" % who["role"], who, moved_piece({"type": "remove", "odo": 413000}, state="removed", busId=None))
        gp, card = "gp-" + n, "j-gp-" + n
        p.lands(SUP, ("jobcards", {"id": card, "busId": b1, "problem": "tyre cut", "status": "open", "outside": True,
                                   "externalVendor": "Royal Tyres", "gatePassNo": n, "gatePassId": gp, "assignees": [],
                                   "partsUsed": [], "partRequests": [], "beforePhotos": [], "afterPhotos": []}))
        t = stamp()
        p.twice("the %s issues its gate pass" % who["role"], who,
                ("gatepasses", {"id": gp, "no": n, "status": "out", "vendorName": "Royal Tyres", "busId": b1, "jobId": card,
                                "componentId": rid, "regNo": b1, "engineNo": "EN-1", "chassisNo": "CH-1", "unitName": "Tyre FL",
                                "unitSerial": "MRF-" + n, "remark": "", "issuedBy": who["id"], "issuedAt": t}),
                moved_piece({"id": "h-out-" + n, "type": "send-out", "vendor": "Royal Tyres", "passId": gp}, state="sent-out"))
        back_ = [("gatepasses", cur("gatepasses", gp, status="returned", returnedAt=stamp(), returnedBy=who["id"],
                                    returnSerial="MRF 0000", serialMismatch=True, cost=1500, returnRemark="",
                                    billPhoto="/uploads/v.jpg")),
                 moved_piece({"id": "h-back-" + n, "type": "return", "vendor": "Royal Tyres", "passId": gp},
                             state="refurbished", busId=None, refurbCount=1)]
        if who in (SUP, OWNER):
            # The cost on the card is the sum of its passes, worked out again on the server: 1500 against 1500.0.
            back_.append(("jobcards", cur("jobcards", card, externalCost=1500)))
        p.twice("the %s takes the piece back on it" % who["role"], who, *back_)
        for store in ("fuel", "def"):
            p.twice("the %s enters a %s fill" % (who["role"], store), who, (store, {
                "id": "%s-%s" % (store, n), "busId": b1, "litres": 210.5, "cost": 19200, "odometer": 412700, "full": True,
                "pump": "IOC Lanka", "place": "", "at": stamp(), "by": who["id"]}))
        if who is not STORE:
            p.twice("the %s corrects the fill" % who["role"], who, ("fuel", cur("fuel", "fuel-" + n, litres=201.5, full=False)))

    print(" Attendance, usage and what the crew sends")
    for who in (OWNER, SUP, CM, OFFICE, STORE, MECH, DRV, CON):
        n = who["role"] + "-" + x
        seen_at = dict(userId=who["id"], lat=25.3, lng=83.0, dist=40, selfie="/uploads/s.jpg", late=False, flagged=False)
        arrived = p.twice("the %s checks in" % who["role"], who, ("attendance", dict(
            seen_at, id="a-in-" + n, type="in", at=stamp())))
        p.twice("the %s checks out, sent eleven minutes later" % who["role"], who, ("attendance", dict(
            seen_at, id="a-out-" + n, type="out", at=stamp() - 11 * 60000)))
        # The server puts its own time in the place of one that cannot be. Ten seconds more than a wrong clock is
        # allowed is no longer so by the phone's next try: it is judged as it was when it first came.
        for word, at in (("missing", None), ("9:30", "9:30"), ("an hour ahead", HOUR),
                         ("just past five minutes ahead", S.MAX_FUTURE_SKEW_MS + 10000)):
            if who in (SUP, DRV):
                timed = p.twice("the %s checks in, the time sent %s: the server's is taken" % (who["role"], word), who, (
                    "attendance", dict(seen_at, id="a-%d-%s" % (len(word), n), type="in",
                                       at=stamp() + at if isinstance(at, int) else at)))
                got = row("attendance", "a-%d-%s" % (len(word), n))[0]
                check("  ...as it was", got["at"] == got["receivedAt"], str(got))
        if who in (SUP, DRV):
            p.twice("the %s checks in on a clock two minutes fast" % who["role"], who, ("attendance", dict(
                seen_at, id="a-fast-" + n, type="in", at=stamp() + 2 * 60000)))
            got = row("attendance", "a-fast-" + n)[0]
            check("  ...and that time stands", got["at"] > got["receivedAt"], str(got))
        if who is DRV:
            RECORDED = "attendance cannot be changed once recorded"
            judged("the driver's check-in with its time taken off: refused", who, said(arrived, at=None), RECORDED)
            judged("  ...one the server timed, with a time that could be: refused", who, said(
                timed, at=json.loads(arrived)[0]["data"]["at"]), RECORDED)
            judged("  ...and from another phone: refused", MECH, timed, RECORDED)
        if who is SUP:
            # A manager may change a check-in, and nothing keeps a word out of its times.
            p.lands(SUP, ("attendance", cur("attendance", "a-in-" + n, at="noon", receivedAt="noon")))
            r = S.push(json.loads(arrived), SUP)
            check("the supervisor's check-in again, its times made words since: answered, not an error",
                  r["applied"] + r["rejected"] == 1, str(r))
        use = {"id": "use-" + n, "userId": who["id"], "name": n, "role": who["role"], "date": DAY, "screens": {"today": 1},
               "acts": {}, "slow": {}, "taps": 3, "firstAt": stamp(), "lastAt": stamp()}
        p.twice("the %s's day of use" % who["role"], who, ("usage", use))
        p.twice("the %s's day of use, later" % who["role"], who, ("usage", dict(
            use, screens={"today": 4, "yard": 1}, acts={"note": 2}, taps=19, lastAt=stamp())))
    for who, driver in ((DRV, own), (CON, con), (MECH, own), (STORE, own), (SUP, own), (OWNER, own)):
        rid = "dr-%s-%s" % (who["role"], x)
        p.twice("the %s reports a fault on a bus" % who["role"], who, ("driverreports", {
            "id": rid, "driverId": driver, "busId": b3, "category": "ac", "problem": "AC not cooling", "photo": "",
            "at": stamp(), "status": "open", "jobId": None, "resolvedAt": None, "by": who["id"]}))
        if who is CON:
            p.twice("the conductor takes their report back", CON, ("driverreports", cur(
                "driverreports", rid, status="cancelled", resolvedAt=stamp())))
    for who, rid in ((SUP, "dr-driver-" + x), (OWNER, "dr-store-" + x)):
        card = "j-dr-%s-%s" % (who["role"], x)
        p.twice("the %s answers a report with a job card" % who["role"], who,
                ("jobcards", {"id": card, "busId": b3, "problem": "AC not cooling", "status": "open", "assignees": [],
                              "partsUsed": [], "partRequests": [], "beforePhotos": [], "afterPhotos": []}),
                ("driverreports", cur("driverreports", rid, status="addressed", jobId=card, resolvedAt=stamp())))
    for who, bus, driver in ((DRV, b3, own), (SUP, b1, d1), (OWNER, b2, d2)):
        n = who["role"] + "-" + x
        p.twice("the %s starts a trip" % who["role"], who, ("trips", {
            "id": "trip-" + n, "busId": bus, "driverId": driver, "fromTo": "Varanasi to Delhi", "allowance": 3000,
            "startedAt": stamp(), "closedAt": None, "status": "active", "expenses": [], "by": who["id"]}))
        p.twice("the %s adds an expense" % who["role"], who, ("trips", cur("trips", "trip-" + n, expenses=[
            {"id": "e-1", "cat": "food", "mode": "cash", "amount": 240, "note": "", "photo": "", "at": stamp(), "by": who["id"]}])))
        p.twice("the %s ends the trip" % who["role"], who, ("trips", cur("trips", "trip-" + n, status="closed", closedAt=stamp())))
        p.twice("the %s's phone logs an arrival" % who["role"], who, ("triplog", {
            "id": "tl-" + n, "routeId": "rt-1", "busId": bus, "stopId": "st-" + n, "day": DAY, "at": stamp(), "actualMin": 1210,
            "scheduledMin": 1200, "deltaMin": 10, "source": "provider"}))

    print(" The office's own records")
    for who in (OWNER, SUP):
        n = who["role"] + "-" + x
        p.twice("the %s adds a stop to a route" % who["role"], who, ("routes", {
            "id": "rt-" + n, "busId": b1, "name": b1, "stops": [{"id": "st-1", "name": "Kachhwa", "lat": 25.2, "lng": 82.7,
                                                                 "radiusM": 150, "schedTime": "20:10"}]}))
        p.twice("the %s deletes the route" % who["role"], who, ("routes", cur("routes", "rt-" + n, _deleted=True)))
        p.twice("the %s records a breakdown" % who["role"], who, ("breakdowns", {
            "id": "bd-" + n, "busId": b1, "system": "engine", "description": "belt snapped", "at": stamp(), "place": "Aurai",
            "odometer": 412800, "downtimeHours": 3, "towed": False, "jobId": None, "reportedBy": who["id"]}))
        inc = "inc-" + n
        p.twice("the %s logs an accident" % who["role"], who, ("incidents", {
            "id": inc, "driverId": d1, "busId": b1, "type": "accident", "note": "bumper", "photo": "", "cost": 0, "at": stamp(),
            "by": who["id"], "photos": ["/uploads/d.jpg"]}))
        p.twice("the %s drafts its claim" % who["role"], who, ("claims", {
            "id": "cl-" + inc, "incidentId": inc, "driverId": d1, "createdAt": stamp()}))
        p.twice("the %s says the insurer was told by phone" % who["role"], who, ("claims", cur(
            "claims", "cl-" + inc, toldOtherWayAt=stamp(), toldHow="phone", toldRef="R-1")))
        p.twice("the %s writes the claim number" % who["role"], who, ("claims", cur("claims", "cl-" + inc, claimNo="CN-991")))
        if p.pair:  # the steps, the follow-ups and the close are written by a version that names what it changed
            p.twice("the %s writes when the surveyor comes" % who["role"], who, ("claims", cur(
                "claims", "cl-" + inc, survey={"name": "Mr Sharma", "phone": "", "date": "2027-01-04"})))
            p.twice("the %s writes a follow-up on it" % who["role"], who, ("claimnotes", {
                "id": "cn-" + n.replace("-", ""), "claimId": "cl-" + inc, "incidentId": inc, "text": "surveyor called", "lookAgain": None}))
            p.twice("the %s closes the claim" % who["role"], who, ("claims", cur(
                "claims", "cl-" + inc, closed={"how": "withdrawn", "date": None, "why": "too small"})))
        p.twice("the %s saves the garage settings" % who["role"], who, ("meta", dict(row("meta", "garage")[0] or {}, **{
            "key": "garage", "lat": 25.3, "lng": 83.0, "radiusM": 200, "locSet": True, "name": "Mahalaxmi", "biz": "Mahalaxmi",
            "lateCutoff": "09:30", "labourRate": 250, "policyInsurer": {}})))
    for who in (OWNER, SUP, CM, OFFICE):
        p.twice("the %s notes a conversation with a crew member" % who["role"], who, ("crewnotes", {
            "id": "cn-%s-%s" % (who["role"], x), "crewId": d1, "at": stamp(), "by": who["id"], "kind": "coaching",
            "text": "asked to call passengers before the stop", "scoreAt": 81, "starsAt": 4.1, "reviewsAt": 12,
            "createdAt": stamp()}))

    print(" The insurance tracker: a save is the bus with its paper, the policy, and which insurer it is with")
    p.lands(OWNER, ("meta", dict(cur("meta", "garage"), insurers=[{"id": "in-1", "name": "Alpha", "email": "", "cc": [], "hours": 48}])))
    for who in (OWNER, SUP, OFFICE):
        n = who["role"] + "-" + x
        bus, one, two = "b-ins-" + n, "2027-12-30", "2027-12-31"
        p.lands(OWNER, ("buses", {"id": bus, "regNo": "UP65 " + n, "odometer": 1000, "docs": [], "photos": []}))

        def held(store, rid, **change):
            """This person's own copy of a record, with `change` made to it. The office's, cut to what it is sent, says
            that only the insurance part of it counts (v2/insure.js partOf)."""
            got = S.redact_for(who, {"store": store, "id": rid, "data": row(store, rid)[0]})["data"]
            return (store, dict(got, **(dict(change, _insurancePart=True) if got.get("_redacted") else change)))

        def paper(day):
            return [{"type": "Insurance", "number": "OG " + n, "expiry": int(time.mktime(time.strptime(day, "%Y-%m-%d"))) * 1000, "photo": ""}]
        term = {"kind": "policy", "busId": bus, "number": "OG " + n, "start": "2027-01-01", "premium": 40000, "idv": 900000, "cover": "comp",
                "pdf": [], "how": "typed"}
        links = dict(row("meta", "garage")[0].get("policyInsurer") or {}, **{S.claim_mail.norm_policy("OG " + n): "in-1"})
        p.twice("the %s adds a bus's policy" % who["role"], who, held("buses", bus, docs=paper(one)),
                ("policies", dict(term, id="po-%s-%s" % (bus, one), expiry=one)), held("meta", "garage", policyInsurer=links))
        p.twice("the %s puts its premium right" % who["role"], who, held("policies", "po-%s-%s" % (bus, one), premium=41000))
        p.twice("the %s corrects its last day" % who["role"], who, held("buses", bus, docs=paper(two)),
                ("policies", dict(term, id="po-%s-%s" % (bus, two), expiry=two, premium=41000, correctedFrom="po-%s-%s" % (bus, one))),
                ("policies", dict(cur("policies", "po-%s-%s" % (bus, one)), _deleted=True, correctedTo="po-%s-%s" % (bus, two))))
        p.twice("the %s puts the policy's document on it" % who["role"], who, held("policies", "po-%s-%s" % (bus, two),
                pdf=["/uploads/" + "a" * 32 + ".pdf"]))
        p.twice("the %s marks the renewal in hand" % who["role"], who, ("policies", {
            "id": "hand-" + bus, "kind": "hand", "busId": bus, "on": True, "note": "with the agent"}))
        p.twice("the %s marks the bus not on the road" % who["role"], who, ("policies", {
            "id": "off-" + bus, "kind": "off", "busId": bus, "on": True, "reason": "sold", "otherWhy": ""}))
        p.twice("the %s puts it back on the road" % who["role"], who, held("policies", "off-" + bus, on=False))

    print(" The names redBus shows")

    def naming(name, status, crew_id, who, old=None):
        """v1's save, which starts from the record it holds; Next's, which makes a new one."""
        return ("rbalias", dict({} if p.pair else (old or {}), id=S._alias_id(name, b1), name=name, regNo=b1, role="driver",
                                status=status, crewId=crew_id, decidedBy=who["id"], decidedAt=stamp()))
    for who in (CM, SUP, OWNER):
        name = "KESAR " + who["role"]
        rid = S._alias_id(name, b1)
        p.twice("the %s says who a name on redBus is" % who["role"], who, naming(name, "crew", d1, who))
        p.twice("the %s says it is somebody else" % who["role"], who, naming(name, "crew", d2, who, row("rbalias", rid)[0]))
        check("  ...and the one before is on its history once",
              [h.get("crewId") for h in row("rbalias", rid)[0].get("history") or []] == [d1], str(row("rbalias", rid)[0]))
        ruled = p.twice("the %s says it is not a name" % who["role"], who, naming(
            name, "generic", None, who, row("rbalias", rid)[0]))
        r = S.push(json.loads(said(ruled, status="crew", crewId=d1)), who)
        check("  ...and that it is one after all, stamped as that was: a change, and it lands", r["applied"] == 1
              and row("rbalias", rid)[0]["crewId"] == d1, "%s %s" % (r, row("rbalias", rid)[0]))
    # A name Claude answered first (names_ai.py's fields): v1 sends them back with a person's answer, and they go.
    rid = S._alias_id("RAMESH JI", b1)
    c = S.db()
    S._upsert_record(c, "rbalias", rid, {
        "id": rid, "name": "RAMESH JI", "regNo": b1, "role": "driver", "status": "crew", "crewId": d1, "auto": True,
        "reason": "the only Ramesh", "evidence": ["b1"], "decidedBy": "claude", "decidedAt": 1, "_by": "claude"}, 1, S._base_rev(c))
    c.commit()
    c.close()
    p.twice("the supervisor corrects a name Claude had answered", SUP, naming("RAMESH JI", "crew", d2, SUP, row("rbalias", rid)[0]))
    store, bare = naming("KESAR bare", "crew", d1, SUP)
    p.twice("a naming that leaves who and when to the server", SUP, (store, {
        k: v for k, v in bare.items() if k not in ("decidedBy", "decidedAt")}))

    print(" Text with half an emoji, and a phone an hour ahead")
    j = "j-2-" + x
    p.lands(SUP, ("jobcards", {"id": j, "busId": b1, "problem": "horn", "status": "open", "assignees": [{"userId": MECH["id"]}],
                               "partsUsed": [], "partRequests": [], "beforePhotos": ["/uploads/b.jpg"],
                               "afterPhotos": ["/uploads/a.jpg"]}))
    p.twice("a note cut through an emoji", MECH, ("jobcards", cur("jobcards", j, notes="horn wire \ud83d")))
    ahead = lambda: S.now_ms() + HOUR
    p.twice("an hour ahead: the crew manager ticks a bus", CM, tick("b7-" + x, True), upd=ahead())
    p.twice("an hour ahead: the supervisor closes a card", SUP, ("jobcards", cur(
        "jobcards", j, status="done", closedAt=ahead())), upd=ahead())
    p.twice("an hour ahead: the owner signs it off", OWNER, ("jobcards", cur(
        "jobcards", j, status="verified", verifiedBy=OWNER["id"], verifiedAt=ahead())), upd=ahead())
    p.twice("an hour ahead: a name on redBus", SUP, naming("KESAR AHEAD", "crew", d1, SUP), upd=ahead())
    g = "gc-ahead-" + x
    p.twice("an hour ahead: the supervisor starts a check", SUP, ("gatechecks", started(g, b1, d1, "Kesar Singh")), upd=ahead())
    p.lands(SUP, step(g, items=AC_FAILED))
    p.twice("an hour ahead: the supervisor sends it to the office", SUP, step(g, status="awaiting"), upd=ahead())
    p.twice("an hour ahead: the owner holds it", OWNER, step(g, status="held", decision=hold("AC first", OWNER["id"])), upd=ahead())

    print(" An old copy: somebody else changed the record since, or this phone did and has not pulled it")
    for store, rid, theirs, mine in (("buses", b1, {"company": "Tata"}, {"engine": "EN-2"}),
                                     ("drivers", d1, {"phone": "9800000002"}, {"address": "Dausa"}),
                                     ("components", "cmp-store-" + x, {"label": "Tyre FL (retread)"}, {"cost": 19000})):
        copy, base = row(store, rid)
        p.lands(OWNER, (store, cur(store, rid, **theirs)))
        same("the supervisor's edit of another field of a %s record" % store, SUP, p.lands(
            SUP, (store, dict(copy, **mine), copy, base)))
    j = "j-5-" + x
    p.lands(SUP, ("jobcards", {"id": j, "busId": b1, "problem": "horn", "status": "open", "assignees": [{"userId": MECH["id"]}],
                               "partsUsed": [], "partRequests": [], "beforePhotos": ["/uploads/b.jpg"],
                               "afterPhotos": ["/uploads/a.jpg"]}))
    copy, base = row("jobcards", j)
    given = dict(copy, assignedTo="u-m2", assignees=[{"userId": "u-m2", "task": ""}])
    p.lands(SUP, ("jobcards", given, copy, base))
    p.twice("a card given to another mechanic, then closed before the phone has pulled that back", SUP, (
        "jobcards", dict(given, status="done", closedAt=stamp()), copy, base))
    j = "j-3-" + x
    p.lands(SUP, ("jobcards", {"id": j, "busId": b1, "problem": "horn", "status": "open", "priority": "medium",
                               "assignees": [{"userId": MECH["id"]}], "partsUsed": [], "partRequests": [],
                               "beforePhotos": ["/uploads/b.jpg"], "afterPhotos": ["/uploads/a.jpg"], "labourHours": 1}))
    copy, base = row("jobcards", j)
    p.lands(STORE, ("jobcards", dict(copy, partRequests=[{"id": "pr-9", "partId": part, "qty": 1}], labourHours=3)))
    ask = dict(copy, partRequests=[{"id": "pr-8", "partId": part, "qty": 2}], labourHours=2, notes="two")
    wire = p.lands(MECH, ("jobcards", ask, copy, base))
    if p.pair:
        same("the mechanic's request on a copy from before the store's: both stay, the larger hours", MECH, wire)
    else:
        # Without base and touched nothing says the phone has not seen the merged card (the slow clock below).
        before = row("jobcards", j)
        r = S.push(json.loads(wire), MECH)
        got = row("jobcards", j)
        check("the mechanic's request on a copy from before the store's: applied again, the same card, a later stamp",
              r["applied"] == 1 and not r["refused"] and got[1] > before[1]
              and S._same_except(before[0], got[0], ()), "%s %s" % (r, got))
    check("  ...and the card has both requests and three hours",
          sorted(q["id"] for q in row("jobcards", j)[0]["partRequests"]) == ["pr-8", "pr-9"]
          and row("jobcards", j)[0]["labourHours"] == 3, str(row("jobcards", j)[0]))

    wire = p.lands(MECH, ("jobcards", cur("jobcards", j, notes="wire mended")))
    p.lands(SUP, ("jobcards", cur("jobcards", j, priority="high")))
    if p.pair:
        same("the mechanic's note, sent again after the supervisor changed the priority: both stand", MECH, wire)
    else:
        judged("the mechanic's note, sent again after the supervisor changed the priority: refused as stale", MECH, wire, "stale")
    copy, base = row("jobcards", j)
    p.lands(SUP, ("jobcards", cur("jobcards", j, priority="low")))
    before, at = row("jobcards", j)
    wire = p.lands(MECH, ("jobcards", dict(copy, beforePhotos=[]), copy, base))
    got, now = row("jobcards", j)
    check("a photo taken off a copy from before that, stamped later: the photo stays, stamped later still for that phone",
          got["beforePhotos"] == before["beforePhotos"] and now > json.loads(wire)[0]["updatedAt"] > at, "%s at %s" % (got, now))

    print(" The sending of a check, sent again after the office decided on it")
    for who, filler, bus, driver, name in runs:
        for word, status in (("held", "held"), ("let go", "approved")):
            g = "gc-late-%s-%s-%s" % (who, status, x)
            p.lands(filler, ("gatechecks", started(g, bus, driver, name)))
            p.lands(filler, step(g, items=AC_FAILED))
            wire = p.lands(filler, step(g, status="awaiting"))
            p.lands(OWNER, step(g, status=status, decision=hold("AC is on the list", OWNER["id"])))
            same("the %s's sending, after the owner %s: applied, the decision stands" % (
                who, "held it" if word == "held" else "let it go"), filler, wire)
            got = row("gatechecks", g)[0]
            check("  ...%s by the owner, on that sending" % word, got["status"] == status
                  and got["decision"]["by"] == OWNER["id"] and got["decision"]["reason"] == "AC is on the list", str(got))
            if status != "held":
                continue
            wire = p.lands(filler, step(g, status="awaiting"))        # nothing re-checked, sent back as it is
            check("  ...the %s, having seen the hold, sends it again as it is: with the office again" % who,
                  row("gatechecks", g)[0]["status"] == "awaiting", str(row("gatechecks", g)[0]))
            p.lands(SUP2, step(g, status="held", decision=hold("still not cold", SUP2["id"])))
            same("  ...and that sending, after a second hold: applied, the second hold stands", filler, wire)
            got = row("gatechecks", g)[0]
            check("  ...held by the other supervisor, the first hold on its history once",
                  got["status"] == "held" and got["decision"]["by"] == SUP2["id"]
                  and [d["by"] for d in got["pastDecisions"]] == [OWNER["id"]], str(got))

    print(" What is not the same write is judged as ever")
    FIXED = "who did the check, when and the selfie cannot be changed"
    WAITING = "only a check waiting for the office can be approved or held"
    WITH_OFFICE = "this check is already with the office or released"
    for who, filler in (("supervisor", SUP), ("driver", DRV)):
        g = "gc-not-%s-%s" % (who, x)
        bus, driver, name = (b1, d1, "Kesar Singh") if who == "supervisor" else (b3, own, "Own Driver")
        start = p.lands(filler, ("gatechecks", started(g, bus, driver, name)))
        for word, change in (("another login", {"userId": SUP2["id"]}), ("another bus", {"busId": b2}),
                             ("another selfie", {"selfie": "/uploads/other.jpg"}), ("another start", {"startedAt": 1})):
            judged("the %s's start with %s: refused" % (who, word), filler, said(start, **change), FIXED)
        judged("the %s's start with another driver: refused" % who, filler, said(start, driverId=d2),
               FIXED if who == "supervisor" else "a driver can only fill in their own gate check")
        judged("the %s's start from another supervisor's phone: refused" % who, SUP2, start, WAITING)
        # A start by the office takes the driver's name from the crew record, whatever was sent. Nothing else does.
        if who == "driver":
            judged("the driver's start with another name: refused", filler, said(start, driverName="Somebody"), FIXED)
        ticked = p.lands(filler, step(g, items=AC_FAILED))
        judged("the %s's answers with another driver's name: refused" % who, filler, said(ticked, driverName="Somebody"), FIXED)
        sending = p.lands(filler, step(g, status="awaiting"))
        other = dict(AC_FAILED, ac={"ok": False, "note": "warm air", "photo": ""})
        judged("the %s's sending with another item: refused" % who, filler, said(sending, items=other),
               WAITING if who == "supervisor" else WITH_OFFICE)
        ruling = p.lands(OWNER, step(g, status="held", decision=hold("AC first", OWNER["id"])))
        judged("the owner's hold with another reason: refused", OWNER, said(ruling, decision={"reason": "go"}), WAITING)
        judged("the owner's hold as a go: refused", OWNER, said(ruling, status="approved"), WAITING)
        judged("the owner's hold with a verdict that is not its own: refused", OWNER, said(
            ruling, decision={"reason": "AC first", "verdict": "go"}), WAITING)
        judged("the owner's hold with no decision on it: refused", OWNER, said(ruling, decision=None), WAITING)
        judged("the owner's hold from another supervisor's phone: refused", SUP2, ruling, WAITING)
        judged("the %s's sending with a decision of their own on it: refused" % who, filler, said(
            sending, decision={"reason": "go"}), "only the office can approve or hold a bus")
        judged("the %s's sending as a go: refused" % who, filler, said(sending, status="approved"),
               "invalid gate check status" if p.pair else "only the office can approve or hold a bus")
        before = row("gatechecks", g)
        r = S.push(json.loads(said(sending, items=other)), filler)
        check("the %s's sending with another item, after the hold: not taken for the one that was held" % who,
              row("gatechecks", g) == before if r["refused"] else row("gatechecks", g)[0]["status"] == "awaiting", str(r))
        if r["applied"]:
            p.lands(OWNER, step(g, status="held", decision=hold("AC first", OWNER["id"])))
        p.lands(filler, step(g, status="released", items=ALL))
        judged("the owner's hold after the %s re-checked and released the bus: refused" % who, OWNER, ruling, WAITING)
    # Nothing the server stores today: a check the owner wrote last, with no decision on it.
    c = S.db()
    data, at = row("gatechecks", g)
    S._upsert_record(c, "gatechecks", g, dict(data, decision=None, _by=OWNER["id"]), at, S._base_rev(c))
    c.commit()
    c.close()
    judged("the owner's hold on a check they wrote last that has no decision: refused, not an error", OWNER, ruling, WAITING)
    # Two people sign the same card off within a minute of each other: the first stands, and the second's phone, which
    # says it was theirs, is given the first's under a later stamp than its own.
    j = "j-4-" + x
    p.lands(SUP, ("jobcards", {"id": j, "busId": b1, "problem": "horn", "status": "open", "assignees": [], "partsUsed": [],
                               "partRequests": [], "beforePhotos": ["/uploads/b.jpg"], "afterPhotos": ["/uploads/a.jpg"]}))
    p.lands(SUP, ("jobcards", cur("jobcards", j, status="done", closedAt=stamp())))
    copy, base = row("jobcards", j)
    p.lands(OWNER, ("jobcards", dict(copy, status="verified", verifiedBy=OWNER["id"], verifiedAt=stamp())))
    wire = p.lands(SUP2, ("jobcards", dict(copy, status="verified", verifiedBy=SUP2["id"], verifiedAt=stamp()), copy, base))
    got, at = row("jobcards", j)
    check("a sign-off a minute after the owner's: the owner's stands, stamped for the second phone to pull",
          got["verifiedBy"] == OWNER["id"] and at > json.loads(wire)[0]["updatedAt"], "%s at %s" % (got, at))
    # A change the server undoes, by the one who wrote the row last, on a clock ten minutes behind: the phone has the
    # stored row already and will not pull it again unless it is stamped later.
    p.lands(MECH, ("jobcards", cur("jobcards", "j-3-" + x, notes="three")))
    copy, base = row("jobcards", "j-3-" + x)
    slow = base - 10 * 60000
    p.lands(MECH, ("jobcards", dict(copy, beforePhotos=[]), copy, base), upd=slow)
    got, at = row("jobcards", "j-3-" + x)
    check("a photo taken off the card, on a phone whose clock is behind: it stays, stamped for the phone to pull",
          got["beforePhotos"] == ["/uploads/b.jpg"] and at > base, "%s at %s, was %s" % (got["beforePhotos"], at, base))
    n = "driver-" + x
    was = row("attendance", "a-in-" + n)[0]
    judged("a driver's check-in with an earlier time: refused", DRV, p.wire(("attendance", dict(was, at=was["at"] - 1))),
           "attendance cannot be changed once recorded")
    rid = S._alias_id("KESAR owner", b1)
    before = row("rbalias", rid)[0]
    p.lands(OWNER, naming("KESAR owner", "crew", d1, OWNER, before))
    got = row("rbalias", rid)[0]
    check("the owner saying the same of a name again, later: dated again, nothing added to its history",
          got["decidedAt"] > before["decidedAt"] and got["history"] == before["history"], str(got))


def dict_id(write, rid):
    return write[0], dict(write[1], id=rid)


def marks(p):
    """The crew hazri's mark (crew-hazri-contract.md §12): the phone never had who, when or the night's stamp, and
    sends its busId-less mark as it made it."""
    man = "d-hz-%s" % p.x
    p.lands(OWNER, ("drivers", {"id": man, "name": "Test Arun", "crewRole": "driver", "status": "active"}))
    night = hazri_rules.night_of(S.now_ms())
    for who in (OWNER, SUP, CM):
        rid = "hz-%s-%s-%s" % (night, p.x, who["id"])
        mark = {"id": rid, "night": night, "crewId": man, "mark": "absent", "over": [], "via": "night",
                "madeAt": S.now_ms()}
        wire = p.twice("the %s's mark in the crew hazri" % who["role"], who, ("hazri", mark))
        if wire:
            judged("...and another mark under its id is not that write", who, said(wire, mark="off"),
                   "a hazri mark cannot be changed or deleted once written")


for phone in (Phone(False), Phone(True)):
    print("\n%s" % ("As Next sends it, with base and touched where it does" if phone.pair
                    else "As v1 and older phones send it"))
    scenes(phone)
    marks(phone)

print("\nEvery store a phone writes, by every role that writes it")
wanted = {(s, r) for s, roles in S.WRITE_ROLES.items() if s not in S.SERVER_INGEST_ONLY for r in roles}
check("each of the %d was sent twice" % len(wanted), wanted <= COVERED, "never sent: %s" % sorted(wanted - COVERED))

print("\n%s" % ("FAILED: %d" % len(FAILS) if FAILS else "ok, sent-again"))
sys.exit(1 if FAILS else 0)
