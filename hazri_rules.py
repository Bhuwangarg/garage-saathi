"""The crew hazri's shape and every rule -- stdlib only, no database, no server.

`docs/v2/plan/crew-hazri-contract.md` §2-§7, §11 and §12 are the spec. Every rule is a pure function over dicts, so
sync_server.py's part is a few calls and each rule is testable without a connection (the insurance_rules.py shape).
Nothing here imports sync_server: it imports this.

NO FUNCTION READS THE CLOCK. `now` is always handed in, and it is the server's: a phone's clock never decides which
night anything belongs to.

next/sheets/hazri.js mirrors the night, seat, proposal, settle and window rules for a phone with no signal. The two
are held together by hazri_vectors.json, so a rule changes there first. Anything ordered "by id" is sorted here and
never left to the order a dict or a store happened to give, or the two sides would differ on equal input.

All proposal rules are in propose_night. A later one (a bus away on a round trip, contract Q11) is a clause there.
"""
import datetime
import math
import re

RULES = 1
NIGHT_END_HOUR, INBOX_HOUR, MAX_AHEAD, REASON_MAX, OVER_MAX, BUSES_MAX, ITEM_MAX = 6, 9, 60, 200, 50, 200, 200
TRUST_MS = 10 * 60 * 1000
MARKS = ("duty", "off", "leave", "absent")
SEATS = ("d1", "d2", "con", "extra")
VIA = ("seat", "night", "leave", "item", "bus", "ran")
REPLAY_STAMPED = ("madeAt", "madeAtUnverified", "receivedAt", "by", "byRole", "byName", "at", "late", "afterClose")

# Contract §5, word for word: a phone shows these to the person whose mark was refused.
REFUSALS = {
    "role": "role may not write this store",
    "server": "the server writes the stored night and the month",
    "immutable": "a hazri mark cannot be changed or deleted once written",
    "id": "a hazri mark needs an id hz-<night>-<id>",
    "night": "a hazri mark needs a night",
    "first": "the hazri began on %s",
    "ahead": "a hazri mark is for no more than 60 nights ahead",
    "shape": "a hazri mark is not in the shape the app writes",
    "person": "a mark names a person in the crew bank",
    "ended_clear": "a night that has ended takes one of the four marks",
    "not_on": "he was not on the hazri that night",
    "closed": "this month is closed; only the owner can change it",
    "bus": "that bus was not on the night's list or let go at its gate",
    "reason": "a change to a night that has ended needs a reason",
    "own_late": "taking a late mark you made yourself needs a reason",
}

# Its own copy of v2_perms.HAZRI_ROLES for the guard's first line; push has already refused the others.
_ROLES = ("owner", "supervisor", "crewmanager")
# What push keeps on a record for itself (sync_server._META): never a difference between a mark and its retry.
_META = ("updatedAt", "_by", "_byRole", "_org", "_createdBy", "_createdRole")
_DAY_MS = 86400000
# 06:00 IST is 00:30 UTC, so a night is a UTC day that starts half an hour late.
_NIGHT_UTC_MS = NIGHT_END_HOUR * 3600000 - 19800000
_EPOCH = datetime.date(1970, 1, 1)
_DAY_RE = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}")
_ENTRY_ID = re.compile(r"hz-[0-9]{4}-[0-9]{2}-[0-9]{2}-[A-Za-z0-9_-]{4,64}")
_REG_RX = re.compile(r"^([A-Z]{2})(\d{1,2})([A-Z]{1,3})(\d{1,4})$")
_HISTORY_DEFAULT, _HISTORY_MIN, _HISTORY_MAX = 70, 62, 36500
_SEATED = ("d1", "d2", "con")
_LET_GO = ("released", "approved")
_HELD = ("held", "awaiting")


# ---- the night (§2) ----

def night_of(ms):
    return (_EPOCH + datetime.timedelta(days=int((ms - _NIGHT_UTC_MS) // _DAY_MS))).isoformat()


def night_start(date):
    return (datetime.date.fromisoformat(date) - _EPOCH).days * _DAY_MS + _NIGHT_UTC_MS


def night_end(date):
    return night_start(date) + _DAY_MS


def add_nights(date, n):
    return (datetime.date.fromisoformat(date) + datetime.timedelta(days=n)).isoformat()


def is_day(v):
    if not isinstance(v, str) or not _DAY_RE.fullmatch(v):
        return False
    try:
        datetime.date.fromisoformat(v)
    except ValueError:
        return False
    return True


def month_of(date):
    return date[:7]


# ---- who sits where, and who is on the hazri (§6 rules 1 and 2) ----

def _num(v):
    return v if isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v) else 0


def _live(r):
    return bool(r) and not r.get("_deleted")


def _active(d):
    return d.get("status") not in ("left", "archived")


def _by_id(rows):
    return sorted(rows, key=lambda r: str(r.get("id")))


def seats_of(crew):
    """v2/seats.js, exactly, with ids for records. test_hazri_seats_parity.js holds the two together."""
    on = {}
    for d in crew or ():
        if not _live(d) or not _active(d) or d.get("busId") in (None, ""):
            continue
        on.setdefault(str(d["busId"]), []).append(d)
    out = {}
    for bus in sorted(on):
        s, loose = {"d1": None, "d2": None, "con": None, "over": []}, []
        for d in _by_id(on[bus]):
            if d.get("crewRole") == "conductor":
                if s["con"] is None:
                    s["con"] = d["id"]
                else:
                    s["over"].append(d["id"])
                continue
            # read strictly, as seats.js does: True is not slot 1
            slot = d.get("driverSlot")
            slot = slot if not isinstance(slot, bool) and slot in (1, 2) else 0
            seat = "d1" if slot == 1 else "d2" if slot == 2 else None
            if seat and s[seat] is None:
                s[seat] = d["id"]
            else:
                loose.append(d["id"])
        for who in loose:
            if s["d1"] is None:
                s["d1"] = who
            elif s["d2"] is None:
                s["d2"] = who
            else:
                s["over"].append(who)
        out[bus] = s
    return out


def roster(crew, logins):
    logins = logins or {}
    out = []
    for d in crew or ():
        if not _live(d) or not _active(d) or d.get("crewRole") not in (None, "", "driver", "conductor"):
            continue
        # a garage login's own record; an id that names no login takes nobody off
        if d.get("userId") and logins.get(d["userId"]) not in (None, "driver", "conductor"):
            continue
        out.append(d["id"])
    return sorted(out, key=str)


# ---- heads (§6.1) ----

def _made(e):
    return (_num(e.get("madeAt")), _num(e.get("receivedAt")), str(e.get("id")))


def heads(entries):
    """One person's current marks for one night, latest made first. Empty when he has no hand mark."""
    over = set()
    for e in entries:
        over.update(e.get("over") or ())
    top = [e for e in entries if e.get("mark") is not None and e.get("id") not in over]
    # a `clear` beside another head says nothing, and a `clear` alone leaves him unmarked
    return sorted((e for e in top if e.get("mark") != "clear"), key=_made, reverse=True)


def _says(e):
    return (e.get("mark"), e.get("busId") if e.get("mark") == "duty" else None)


def _effect(crew_id, mark, bus=None, seat=None):
    out = {"crewId": crew_id, "mark": mark}
    if mark == "duty":
        out["busId"], out["seat"] = bus, seat
    return out


def _effect_of(crew_id, e):
    return _effect(crew_id, e.get("mark"), e.get("busId"), e.get("seat"))


def _two_heads(crew_id, top):
    """The answers of a `marks:` item: the latest, then the next one that says something else."""
    other = next(e for e in top[1:] if _says(e) != _says(top[0]))
    return [{"effects": [_effect_of(crew_id, top[0])]}, {"effects": [_effect_of(crew_id, other)]}]


def _count(people):
    counts = {m: 0 for m in MARKS}
    for p in people.values():
        if p["mark"] in counts:
            counts[p["mark"]] += 1
    return counts


# ---- how a night is proposed (§6) ----

def _norm_reg(s):
    # sync_server.norm_reg, which this file may not import: bus items are ordered by it on both sides
    n = (s or "").upper().replace(" ", "").replace("-", "")
    m = _REG_RX.match(n)
    if not m:
        return n
    state, district, series, number = m.groups()
    return state + district.zfill(2) + series + number.zfill(4)


def _board(s):
    s = s or {}
    return {"d1": s.get("d1"), "d2": s.get("d2"), "con": s.get("con"), "over": list(s.get("over") or ())}


def _seated(board):
    return [(seat, board[seat]) for seat in _SEATED if board.get(seat) is not None]


def propose_night(inp):
    night, ended, at = inp["night"], bool(inp.get("ended")), inp["at"]
    crew = inp.get("crew") or []
    on_roster = roster(crew, inp.get("logins"))
    regs = {b["id"]: _norm_reg(str(b.get("regNo") or "")) for b in inp.get("buses") or () if _live(b)}
    seats = seats_of(crew)
    end = {b: _board(seats.get(str(b))) for b in regs}

    # Once a night has ended, only what had reached the server by its end is read. `afterClose` is inert.
    by_person = {}
    for e in _by_id(inp.get("entries") or ()):
        if e.get("night", night) != night or e.get("_deleted") or e.get("afterClose") or e.get("crewId") is None:
            continue
        if ended and not _num(e.get("receivedAt")) < at:
            continue
        by_person.setdefault(e["crewId"], []).append(e)

    checks = {}
    for k in _by_id(inp.get("checks") or ()):
        if _live(k) and k.get("busId") in regs:
            checks.setdefault(k["busId"], []).append(k)

    def when(k):
        return (_num(k.get("boardAt")) or _num(k.get("startedAt")), str(k.get("id")))

    gate, let_go, held, counted = {}, set(), {}, {}
    for b in regs:
        mine = sorted(checks.get(b, ()), key=when)
        released = [k for k in mine if k.get("status") in _LET_GO]
        if released:
            let_go.add(b)
        elif any(k.get("status") in _HELD for k in mine):
            held[b] = [k for k in mine if k.get("status") in _HELD][-1]["id"]
        # a check from before this build has no stamped board: the bus was let go, and the end board is read
        gate[b] = [(k, _board(k["board"])) for k in released if k.get("board")]
        counted[b] = gate[b][-1][1] if gate[b] else end[b]

    record = inp.get("list")
    list_set = _live(record)
    if list_set:
        ticks = record.get("buses") or {}
        listed = {b for b, t in ticks.items() if b in regs and t.get("running") is True
                  and (not ended or (_num(t.get("at")) and t["at"] < at))}
    else:
        listed = {b for b in regs if _seated(end[b]) or b in let_go}
    off_list = let_go - listed if list_set else set()

    def ref_reading(b, ref):
        ref["counted"] = "gate" if gate[b] else "end"
        if gate[b]:
            ref["checkId"] = gate[b][-1][0]["id"]
        return ref

    def crew_of(b):
        return [(seat, who) for seat, who in _seated(counted[b]) if who in roster_set]

    roster_set = set(on_roster)
    unset, bus_items = [], []
    # An empty proposed list asks nothing: no answer could move anybody (§6.2), and a garage with no crew on a bus
    # would otherwise be asked every morning (review the-flow-5)
    if not list_set and ended and listed:
        unset.append({"id": "unset", "kind": "unset", "ref": {"buses": sorted(listed)},
                      "answers": [{"effects": []}, {"choose": "buses"}]})
    if list_set:
        for b in sorted(regs, key=lambda b: (regs[b], str(b))):
            item = None
            if b in off_list:
                same = crew_of(b)
                item = ("offlist", {"checkId": (gate[b][-1][0] if gate[b] else
                                                [k for k in checks[b] if k.get("status") in _LET_GO][-1])["id"]},
                        [{"effects": [_effect(w, "duty", b, s) for s, w in same]},
                         {"effects": [_effect(w, "off") for _, w in same]}])
            elif b in listed and b in held:
                same = [(s, w) for s, w in _seated(end[b]) if w in roster_set]
                item = ("held", {"checkId": held[b]},
                        [{"effects": [_effect(w, "duty", b, s) for s, w in same]},
                         {"effects": [_effect(w, "off") for _, w in same]}])
            elif b in listed and b not in let_go and not _seated(end[b]):
                item = ("empty", {}, [{"effects": []}, {"choose": "bus"}])
            if item:
                bus_items.append({"id": "%s:%s" % (item[0], b), "kind": item[0], "busId": b, "ref": item[1],
                                  "answers": item[2]})
    covered = {i["busId"]: i["id"] for i in bus_items if i["kind"] in ("held", "offlist")}

    # every (bus, seat) a person has in a counted reading, on the list or on an off-list bus the gate let go
    places, overflow = {}, {}
    for b in sorted(listed | {b for b in off_list if gate[b]}, key=str):
        for seat, who in _seated(counted[b]):
            places.setdefault(who, []).append((bool(gate[b]), when(gate[b][-1][0]) if gate[b] else (0, ""), b, seat))
        if b in listed:
            for who in counted[b]["over"]:
                overflow.setdefault(who, b)

    people, person_items = {}, []
    for c in on_roster:
        mine = by_person.get(c, [])
        top = heads(mine)
        # best first: a gate reading beats the end board, and a later gate reading an earlier one
        at_seat = sorted(places.get(c, []), reverse=True)

        def add(kind, ref, answers, c=c):
            person_items.append({"id": "%s:%s" % (kind, c), "kind": kind, "crewId": c, "ref": ref,
                                 "answers": answers})
            return "%s:%s" % (kind, c)

        def person(mark, rests, bus=None, seat=None, entry=None, item=None):
            p = {"mark": mark, "rests": rests}
            if mark == "duty":
                p["busId"], p["seat"] = bus, seat
            if entry:
                p["entryId"] = entry
            if item:
                p["item"] = item
            people[c] = p

        if top:
            e, mark = top[0], top[0]["mark"]
            listed_seat = [p for p in at_seat if p[2] in listed]
            if any(_says(x) != _says(e) for x in top[1:]):
                item = add("marks", {"entries": [x["id"] for x in top]}, _two_heads(c, top))
                person(mark, "mark", e.get("busId"), e.get("seat"), e["id"], item)
            elif mark == "duty":
                # the bus he was answered onto if he sat there, else wherever he did sit, else the entry's word
                p = next((p for p in at_seat if p[2] == e.get("busId")), at_seat[0] if at_seat else None)
                person(mark, "mark", p[2] if p else e.get("busId"), p[3] if p else e.get("seat"), e["id"])
            elif mark in ("absent", "leave") and listed_seat:
                b, seat = listed_seat[0][2], listed_seat[0][3]
                item = add("seated", ref_reading(b, {"entryId": e["id"], "busId": b, "seat": seat}),
                           [{"effects": [_effect(c, mark)]}, {"effects": [_effect(c, "duty", b, seat)]}])
                person(mark, "mark", entry=e["id"], item=item)
            else:
                person(mark, "mark", entry=e["id"])
        elif at_seat:
            gates = [p for p in at_seat if p[0]]
            item = covered.get(at_seat[0][2])
            if len(gates) > 1:
                later, earlier = gates[0], gates[1]
                item = add("two", {"checks": [later[1][1], earlier[1][1]]},
                           [{"effects": [_effect(c, "duty", later[2], later[3])]},
                            {"effects": [_effect(c, "duty", earlier[2], earlier[3])]}])
            p = at_seat[0]
            person("duty", "gate" if p[0] else "end", p[2], p[3], item=item)
        elif c in overflow:
            b = overflow[c]
            item = add("over", ref_reading(b, {"busId": b}),
                       [{"effects": [_effect(c, "off")]}, {"effects": [_effect(c, "duty", b, "extra")]}])
            person("off", "none", item=item)
        else:
            person("off", "none")

    buses = {}
    for b in sorted(regs, key=str):
        if b not in listed and b not in checks and not _seated(end[b]):
            continue
        buses[b] = {
            "reg": regs[b],
            "onList": b in listed if list_set else None,
            "end": end[b],
            "checks": [{"id": k["id"], "status": k.get("status"), "at": when(k)[0],
                        "board": _board(k["board"]) if k.get("board") else None}
                       for k in sorted(checks.get(b, ()), key=when)],
            "counted": "gate" if gate[b] else "end",
            "checkId": gate[b][-1][0]["id"] if gate[b] else None,
        }
    ran = let_go | {b for b in listed if _seated(counted[b])}
    night_at = night_start(night)
    return {
        "night": night, "rules": RULES, "at": night_at, "endAt": night_at + _DAY_MS,
        "listSet": list_set, "list": sorted(listed, key=str),
        "people": people, "buses": buses, "items": unset + bus_items + person_items,
        "counts": _count(people),
        "busCounts": {"noGate": len(listed - let_go),
                      "emptySeat": sum(1 for b in ran if not counted[b]["d1"] or not counted[b]["con"])},
    }


# ---- after the night ends (§7) ----

def settle(stored, entries, month, now):
    """The stored night with what came later laid over it. `month` and `now` are part of the signature both sides
    share; no rule of §7 reads them yet (an entry carries its own `late` and `afterClose`)."""
    night = stored["night"]
    mine = [e for e in entries or () if e.get("night", night) == night and not e.get("_deleted")]
    mine.sort(key=lambda e: (_num(e.get("receivedAt")), str(e.get("id"))))
    had = set(stored.get("entries") or ())
    post = [e for e in mine if e.get("id") not in had]

    people, derived = {}, []
    for c in sorted(stored.get("people") or {}, key=str):
        was = stored["people"][c]
        changes = [e for e in post if e.get("crewId") == c and not e.get("late") and not e.get("afterClose")
                   and e.get("mark") is not None and (e.get("reason") or e.get("item"))]
        top = heads(changes)
        if not top:
            people[c] = {k: was[k] for k in ("mark", "busId", "seat", "rests", "entryId") if k in was}
            continue
        e = top[0]
        p = {"mark": e["mark"], "rests": "mark", "entryId": e["id"]}
        if e["mark"] == "duty":
            p["busId"], p["seat"] = e.get("busId"), e.get("seat")
        people[c] = p
        if any(_says(x) != _says(e) for x in top[1:]):
            derived.append({"id": "marks:%s:%s" % (c, e["id"]), "kind": "marks", "crewId": c,
                            "ref": {"entries": [x["id"] for x in top]}, "answers": _two_heads(c, top),
                            "derived": True})

    late = []
    for e in post:
        c = e.get("crewId")
        if not (e.get("late") or e.get("afterClose")) or e.get("mark") is None or c not in people:
            continue
        if _says(e) == _says(people[c]):
            continue
        item = {"id": "late:%s" % e["id"], "kind": "late", "crewId": c, "ref": {"entryId": e["id"]},
                "answers": [{"effects": [_effect_of(c, people[c])]}, {"effects": [_effect_of(c, e)]}],
                "derived": True}
        if e.get("afterClose"):
            item["ref"]["afterClose"] = item["afterClose"] = True
        late.append(item)

    named = {}
    for e in mine:
        if e.get("item") and not e.get("afterClose"):
            named.setdefault(e["item"], e["id"])
    items = [dict(i, settled=named.get(i["id"])) for i in list(stored.get("items") or ()) + derived + late]
    return {
        "people": people, "items": items,
        "open": sum(1 for i in items if i["settled"] is None and not i.get("afterClose")),
        "afterClose": [i["ref"]["entryId"] for i in items if i.get("afterClose") and i["settled"] is None],
        "counts": _count(people),
    }


# ---- the entry guard (§5) ----

def _shape_ok(d, night):
    mark, item, crew_id = d.get("mark"), d.get("item"), d.get("crewId")
    until, reason, buses, over = d.get("until"), d.get("reason"), d.get("buses"), d.get("over")
    if mark not in MARKS + ("clear", None):
        return False
    if mark == "duty" and not (isinstance(d.get("busId"), str) and d["busId"] and d.get("seat") in SEATS):
        return False
    if until is not None and not (mark == "leave" and is_day(until) and night <= until <= add_nights(night, MAX_AHEAD)):
        return False
    if reason is not None and not (isinstance(reason, str) and len(reason) <= REASON_MAX):
        return False
    if item is not None and not (isinstance(item, str) and 0 < len(item) <= ITEM_MAX
                                 and type(d.get("answer")) is int and d["answer"] in (0, 1)):
        return False
    if buses is not None and not (isinstance(buses, list) and len(buses) <= BUSES_MAX
                                  and all(isinstance(b, str) for b in buses)
                                  and item == "unset" and d.get("answer") == 1):
        return False
    if not (isinstance(over, list) and len(over) <= OVER_MAX
            and all(isinstance(i, str) and i.startswith("hz-") for i in over)):
        return False
    if crew_id is None:
        # nobody is named only by an answer that changes nobody
        return item is not None and mark is None
    return isinstance(crew_id, str) and bool(crew_id) and (mark is not None or item is not None)


def _left_unticked(crew_id, item, now, entries):
    """Whether the latest "which ran" answer to `item` left unticked a bus he stands on duty on, one it asked about.
    Off for him is then what that answer writes (next/sheets/hazri.js setRan); for anybody else it is a change."""
    ran = [e for e in entries if e.get("item") == item["id"] and e.get("answer") == 1 and e.get("mark") is None
           and isinstance(e.get("buses"), list) and not e.get("_deleted") and not e.get("afterClose")]
    if not ran:
        return False
    latest = max(ran, key=lambda e: (_num(e.get("receivedAt")), str(e.get("id"))))
    p = now["people"].get(crew_id) or {}
    return (p.get("mark") == "duty" and p.get("busId") in ((item.get("ref") or {}).get("buses") or ())
            and p.get("busId") not in latest["buses"])


def _fits(data, stored, now, entries):
    """§5 #15: the entry is what one answer of one item of this night writes. `now` is the night as settle gives it."""
    item = next((i for i in now["items"] if i["id"] == data["item"]), None)
    if item is None or data["answer"] >= len(item["answers"]):
        return False
    answer = item["answers"][data["answer"]]
    mark, crew_id = data.get("mark"), data.get("crewId")
    on_roster = crew_id in (stored.get("people") or {})
    if answer.get("choose") == "bus":
        return mark == "duty" and data["busId"] == item["busId"] and data["seat"] in _SEATED and on_roster
    if answer.get("choose") == "buses":
        return ((mark is None and data.get("buses") is not None)
                or (mark == "off" and on_roster and _left_unticked(crew_id, item, now, entries)))
    if mark is None:
        return crew_id is None or crew_id == item.get("crewId")
    return any(all(data.get(k) == f.get(k) for k in ("crewId", "mark", "busId", "seat"))
               for f in answer["effects"])


def _own_late(data, actor, entries):
    """§5 #15a: whether this answer takes (answer 1) a `late:` mark that a supervisor or crew manager made himself.

    Without a reason that would be his own word approved by himself: a mark made after the end with an earlier
    `madeAt`, then taken, moves a stored mark on one person's say-so. Another's late mark is a second pair of eyes, and
    keeping the stored mark (answer 0) moves nothing. The owner is not held: the change log is his own. A late entry
    with no `by` (the guard stamps one on every entry, so only a hand edit lacks it) cannot be shown to be another's,
    and counts as his own."""
    item = data.get("item")
    if actor.get("role") == "owner" or data.get("answer") != 1 or not item.startswith("late:"):
        return False
    late = next((e for e in entries if e.get("id") == item[5:]), None) or {}
    by = late.get("by")
    return not isinstance(by, str) or not by or by == actor["id"]


def guard_entry(rid, data, actor, old, read, now):
    """One pushed `hz-` entry: a refusal, or None with `data` corrected in place.

    Who and when are the server's word, so they are written over whatever the phone sent."""
    if actor.get("role") not in _ROLES:
        return REFUSALS["role"]
    if rid.startswith(("hn-", "hm-")):
        return REFUSALS["server"]
    # normalised before anything is compared, so a retry reads the same as what was stored from it
    if isinstance(data.get("reason"), str):
        data["reason"] = data["reason"].strip() or None
    if data.get("mark") != "duty":
        data["busId"] = data["seat"] = None
    data.setdefault("id", rid)
    if old:
        skip = REPLAY_STAMPED + _META
        if data.get("_deleted") or any(data.get(k) != old.get(k) for k in (set(data) | set(old)) if k not in skip):
            return REFUSALS["immutable"]
        for k in REPLAY_STAMPED:
            data.pop(k, None)
            if k in old:
                data[k] = old[k]
        return None
    if data.get("_deleted"):
        return REFUSALS["immutable"]
    if not _ENTRY_ID.fullmatch(rid) or data["id"] != rid:
        return REFUSALS["id"]
    night = data.get("night")
    if not is_day(night) or night != rid[3:13]:
        return REFUSALS["night"]
    first = read("first", None)
    if first and night < first:
        return REFUSALS["first"] % first
    if night > add_nights(night_of(now), MAX_AHEAD):
        return REFUSALS["ahead"]
    made = data.get("madeAt")
    if not _shape_ok(data, night) or isinstance(made, bool) or not isinstance(made, (int, float)) \
            or not math.isfinite(made):
        return REFUSALS["shape"]

    for k in ("madeAtUnverified", "late", "afterClose"):
        data.pop(k, None)
    if made > now:
        made = data["madeAt"] = now
    elif now - made > TRUST_MS:
        data["madeAtUnverified"] = True
    data.update(receivedAt=now, by=actor["id"], byRole=actor["role"], byName=actor.get("name"),
                at=night_start(night))

    mark, crew_id, item = data.get("mark"), data.get("crewId"), data.get("item")
    end = night_end(night)
    # A night that is stored has ended, whatever this container's clock says: another's a moment ahead may have stored
    # it, and a mark taken as the running night's after that is in no stored night and never read.
    stored = read("night", night)
    if now < end and not stored:
        if crew_id is not None and not _live(read("crew", crew_id)):
            return REFUSALS["person"]
        return None
    if mark == "clear":
        return REFUSALS["ended_clear"]
    if crew_id is not None and stored and crew_id not in (stored.get("people") or {}):
        return REFUSALS["not_on"]
    closed = read("month", month_of(night))
    if closed and actor["role"] != "owner":
        if made < closed["closedAt"]:
            data["afterClose"] = True
            return None
        return REFUSALS["closed"]
    if data.get("reason"):
        if mark not in MARKS:
            return REFUSALS["ended_clear"]
        # with no stored night there is no list to judge the bus against, and the change stands
        if mark == "duty" and stored and data["busId"] not in (stored.get("list") or ()):
            checks = ((stored.get("buses") or {}).get(data["busId"]) or {}).get("checks") or ()
            if not any(k.get("status") in _LET_GO for k in checks):
                return REFUSALS["bus"]
        return None
    if item is not None and stored:
        entries = read("entries", night) or []
        if _fits(data, stored, settle(stored, entries, closed, now), entries):
            # refused, and not left to #16: a made-up madeAt before the end must not turn it into another late mark
            return REFUSALS["own_late"] if _own_late(data, actor, entries) else None
    # made in time and only slow to arrive: kept, and changes nothing until somebody takes it
    if made < end:
        data["late"] = True
        return None
    return REFUSALS["reason"]


# ---- what a phone is sent (§11) ----

def history_days(raw):
    try:
        days = int(str(raw).strip())
    except ValueError:
        return _HISTORY_DEFAULT
    return min(max(days, _HISTORY_MIN), _HISTORY_MAX)


def window_floor(now, days):
    night = night_of(now - days * _DAY_MS)
    return night, month_of(night)


def kept(rid, now, days):
    night, month = window_floor(now, days)
    return rid[3:10] >= month if rid.startswith("hm-") else rid[3:13] >= night


def kept_sql(now, days):
    night, month = window_floor(now, days)
    return ("(store<>'hazri' OR (substr(id,1,3)='hm-' AND substr(id,4,7)>=?) "
            "OR (substr(id,1,3)<>'hm-' AND substr(id,4,10)>=?))", [month, night])
