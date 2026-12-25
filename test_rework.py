#!/usr/bin/env python3
"""A poor repair goes back: the job is open again, and what it was before is kept by the server.

docs/v2/plan/saathi-next-follow-up-ui.md section 1; contract 4.4 (`jobcards`) and 4.7. The office opens a job somebody
closed or signed off, and says what is not right. The card is as if nobody had started it, and an entry of `reworks` has
who sent it back, when, why, who had worked on it, and the start, the finish and the closing it had. Phones send a card
whole, so the copy of a phone that has not heard of it still has all of that, and one from before this version does not
know the two fields at all.

What must hold (the numbers are the plan's rules):
  - an older phone neither loses nor brings back anything: what its person did lands, the closing, the sign-off and the
    times of the first round stay away, and the entry and the count stay (1, 5, 6, 8); older than the send-back, its copy
    is refused as stale and changes nothing;
  - (2) the entry is the server's own but for its id and its reason, the count goes up by one, and closing and sign-off are
    gone, after the next write too; without a reason it is refused;
  - (3) the first app's "send back" says neither who nor why, and counts the same;
  - (4) the same request twice counts once, with the number of its sending, without it and without a base; and when the
    job was closed again in between, it stays closed;
  - (1) nobody writes an entry or a count of their own;
  - (7) a job sent back closes on new after photos, but for one at an outside workshop;
  - two people at once: the first entry stands; a sign-off just after it is refused, a note made meanwhile lands;
  - how often a copy says the job was sent back is which repair it is about, whatever the clocks say: a phone with no signal
    may send back, repair and close again in one go; a start, a finish, a closing, a sign-off and the photos of a phone that
    had not heard of the send-back are of the repair before (the check of 25 Dec);
  - the change log has one line for it, with the reason.

Drives push() against a throwaway SQLite file.

    /usr/bin/python3 test_rework.py
"""
import json
import os
import secrets
import sys
import tempfile
import time

os.environ["DB_PATH"] = tempfile.mktemp(suffix=".db")
os.environ.pop("ENABLE_DEMO_SEED", None)
for _k in ("DATABASE_URL", "TURSO_URL", "TURSO_DATABASE_URL"):
    os.environ.pop(_k, None)
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import sync_server as S  # noqa: E402

FAILS = []
OWNER = {"id": "u-own", "role": "owner", "name": "Test Owner"}
SUP = {"id": "u-sup", "role": "supervisor", "name": "Test Supervisor"}
SUP2 = {"id": "u-sup2", "role": "supervisor", "name": "Second Supervisor"}
STORE = {"id": "u-st", "role": "store", "name": "Test Store"}
MECH = {"id": "u-m1", "role": "mechanic", "name": "Test Mechanic"}
CLOSING = ("closedAt", "closedBy", "verifiedAt", "verifiedBy")
TIMES = ("startAt", "completeAt", "outAt")
NEEDS_WHY = "sending a job back needs a reason"
NEEDS_PHOTOS = "a job sent back needs new after photos to close"
B1, A1, A2, A3 = "/uploads/b1.jpg", "/uploads/a1.jpg", "/uploads/a2.jpg", "/uploads/a3.jpg"
S._gate_alert = lambda check_: None


def check(label, cond, detail=""):
    print("  %s  %s" % ("ok " if cond else "FAIL", label))
    if not cond:
        if detail:
            print("        " + str(detail)[:900])
        FAILS.append(label)


_last = [0]


def stamp():
    """A phone's clock at the moment it saves, a little later each time."""
    _last[0] = max(_last[0] + 3, S.now_ms())
    return _last[0]


def row(rid):
    """(the card, its stamp), or ({}, 0)."""
    c = S.db()
    try:
        got = c.execute("SELECT data, updatedAt FROM records WHERE store='jobcards' AND id=?", (rid,)).fetchone()
    finally:
        c.close()
    return (json.loads(got[0]), got[1]) if got else ({}, 0)


def changed(copy, sent):
    """`touched` as the phone works it out: every top-level field where what it sends differs from its copy."""
    gone = object()
    return sorted(k for k in set(copy) | set(sent) if k not in S._META and copy.get(k, gone) != sent.get(k, gone))


NEXT, PAIR, OLD = "Next", "a phone with base and touched", "a phone from before them"
_no = [0]


def wire(kind, rec, frm=None, upd=None):
    """The bytes of one save. `frm` is the (copy, stamp) it was made from; the stored card when none is given."""
    copy, base = frm or row(rec["id"])
    upd = upd or stamp()
    r = {"store": "jobcards", "id": rec["id"], "data": dict(rec, updatedAt=upd), "updatedAt": upd}
    if kind != OLD:
        r.update(base=base, touched=changed(copy, rec))
    if kind == NEXT:
        _no[0] += 1
        r["sending"] = {"id": ["page1", _no[0]]}
    return json.dumps([r])


def push(actor, w):
    return S.push(json.loads(w), actor)


def reasons(r):
    return [x.get("reason") for x in r["refused"]]


def landed(r):
    return r["applied"] == 1 and not r["refused"]


def save(kind, actor, rec, frm=None, upd=None):
    return push(actor, wire(kind, rec, frm, upd))


def must(kind, actor, rec, frm=None):
    r = save(kind, actor, rec, frm)
    if not landed(r):
        raise AssertionError("setting the scene: %s" % r)
    return row(rec["id"])


def job(rid, signed=False, **kw):
    """A job opened, started, finished and closed (signed off too), each by whoever does that; every copy on the way."""
    c = {}
    c["new"] = must(NEXT, SUP, dict({
        "id": rid, "busId": "b1", "problem": "AC not cooling", "priority": "medium", "status": "open", "remark": "",
        "notes": "", "reportedBy": SUP["id"], "assignedTo": MECH["id"], "assignees": [{"userId": MECH["id"], "task": ""}],
        "enterAt": stamp(), "startAt": None, "completeAt": None, "outAt": None, "labourHours": 0, "beforePhotos": [B1],
        "afterPhotos": [], "partsUsed": [], "partRequests": [], "coreReturns": [], "externalVendor": "", "externalCost": 0,
        "closedAt": None, "closedBy": None, "verifiedBy": None, "verifiedAt": None, "createdAt": stamp()}, **kw))
    c["begun"] = must(NEXT, MECH, dict(c["new"][0], status="in-progress", startAt=stamp()))
    c["ready"] = must(NEXT, MECH, dict(c["begun"][0], completeAt=stamp(), labourHours=3, afterPhotos=[A1, A2],
                                       notes="gas topped up"))
    c["done"] = must(NEXT, SUP, dict(c["ready"][0], status="done", closedAt=stamp(), outAt=stamp()))
    if signed:
        c["signed"] = must(NEXT, OWNER, dict(c["done"][0], status="verified", verifiedBy=OWNER["id"], verifiedAt=stamp()))
    return c


def back(copy, why, rid=None, **entry):
    """The card as Next writes it when somebody sends it back, with the phone's own idea of the entry."""
    e = dict({"id": rid or "rw-" + secrets.token_hex(4), "reason": why, "at": stamp(), "by": "u-x", "from": copy["status"],
              "crew": [MECH["id"]], "after": len(copy["afterPhotos"]), "labourHours": copy.get("labourHours")},
             **{f: copy.get(f) for f in CLOSING + TIMES})
    e.update(entry)
    return dict(copy, status="open", reworkCount=(copy.get("reworkCount") or 0) + 1,
                reworks=(copy.get("reworks") or []) + [e], **dict.fromkeys(CLOSING + TIMES))


def first_app(copy):
    """The same as the first app's rejectJob() writes it."""
    return dict(copy, status="in-progress", closedAt=None, reworkCount=(copy.get("reworkCount") or 0) + 1)


def reason_of(rid):
    return row(rid)[0]["reworks"][-1]["reason"]


def is_open(d, n=1):
    """Open, with nothing of a round before on it and `n` entries, as many as it counts."""
    return (d.get("status") in ("open", "in-progress") and all(d.get(f) is None for f in CLOSING)
            and len(d.get("reworks") or []) == n and d.get("reworkCount") == n)


def old_times(d, before):
    return [f for f in TIMES if d.get(f) is not None and d[f] == before[f]]


def log(rid):
    return S.read_changelog(store="jobcards", rid=rid)["rows"]


S.bootstrap()
PART = [{"id": "pr-1", "partId": "p-1", "partName": "Compressor", "qty": 1, "status": "requested"}]

print("An older phone, on the copy it had before the job was sent back")
for how in ("Next", "the first app"):
    x = how[-3:].strip()
    send_back = (lambda d: back(d, "still blows warm")) if how == "Next" else first_app
    kind = NEXT if how == "Next" else OLD
    print(" Sent back from %s" % how)

    c = job("j-store-" + x)
    must(kind, SUP, send_back(c["done"][0]))
    r = save(OLD, STORE, dict(c["done"][0], partRequests=PART))
    d, at = row("j-store-" + x)
    check("a storekeeper's part on the closed copy: it lands, and the job stays open (6)", landed(r)
          and d["partRequests"] == PART and is_open(d), "%s %s" % (r, d))
    check("  ...with no start, finish or out of the first round (8)", not old_times(d, c["done"][0]), d)

    c = job("j-sup-" + x)
    must(kind, OWNER, send_back(c["done"][0]))
    r = save(OLD, SUP, dict(c["done"][0], remark="ask the customer"))
    d, at = row("j-sup-" + x)
    check("a supervisor's remark on it: the same (6, 8)", landed(r) and d["remark"] == "ask the customer" and is_open(d)
          and not old_times(d, c["done"][0]), "%s %s" % (r, d))

    c = job("j-mech-" + x)
    must(kind, SUP, send_back(c["done"][0]))
    r = save(OLD, MECH, dict(c["ready"][0], notes="gas topped up, belt checked", afterPhotos=[A1, A2, A3]))
    d, at = row("j-mech-" + x)
    check("the mechanic's note and photo on the copy they had finished: both land, and it is not finished (8)", landed(r)
          and d["notes"].endswith("belt checked") and A3 in d["afterPhotos"] and is_open(d)
          and not old_times(d, c["done"][0]), "%s %s" % (r, d))

    c = job("j-sign-" + x, signed=True)
    must(kind, OWNER, send_back(c["signed"][0]))
    r = save(OLD, STORE, dict(c["signed"][0], partRequests=PART))
    d, at = row("j-sign-" + x)
    check("a storekeeper's part on the signed-off copy: it lands, and the job stays open (6)", landed(r)
          and d["partRequests"] == PART and is_open(d) and not old_times(d, c["signed"][0]), "%s %s" % (r, d))

    for who, what in ((STORE, "a storekeeper's"), (SUP, "a supervisor's")):
        rid = "j-late-%s-%s" % (who["role"], x)
        c = job(rid)
        early = stamp()
        must(kind, OWNER, send_back(dict(c["done"][0], priority="high", remark="passenger seats")))
        before = row(rid)
        r = save(OLD, who, dict(c["done"][0], notes="from the first round"), upd=early)
        check("%s copy older than the send-back: stale, as ever, and nothing of it comes in" % what,
              reasons(r) == ["stale"] and row(rid) == before, "%s %s" % (r, row(rid)))
        r = save(OLD, who, {k: v for k, v in dict(c["ready"][0], notes="n").items() if v is not None}, upd=early)
        check("  ...nor of one from before the closing, which in the first app has no field for that yet", reasons(r) == [
            "stale"] and row(rid) == before, "%s %s" % (r, row(rid)))

    c = job("j-after-" + x)
    must(kind, OWNER, send_back(c["done"][0]))
    has = row("j-after-" + x)[0]
    r = save(OLD, SUP, {k: v for k, v in dict(has, remark="tomorrow").items() if k not in ("reworks", "reworkCount")})
    d, at = row("j-after-" + x)
    check("a phone that drops both fields from the card it pulled: they stay (1)", landed(r) and is_open(d)
          and d["reworks"] == has.get("reworks") and d["remark"] == "tomorrow", "%s %s" % (r, d))
    check("  ...stamped above its own save, so that it hears of them", at > _last[0], "%s, sent at %s" % (at, _last[0]))
    r = save(OLD, SUP, dict(d, status="done", closedAt=stamp(), closedBy=SUP["id"]))
    check("it closes the job on the photos it had: refused (7)", reasons(r) == [NEEDS_PHOTOS]
          and row("j-after-" + x)[0]["status"] != "done", r)
    r = save(OLD, SUP, dict(d, status="done", closedAt=stamp(), outAt=stamp(), closedBy=SUP["id"], afterPhotos=[A1, A2, A3]))
    d2, _ = row("j-after-" + x)
    check("  ...on a new one: closed, counted once, and the entry stays", landed(r) and d2["status"] == "done"
          and d2["closedBy"] == SUP["id"] and d2.get("reworkCount") == 1 and d2.get("reworks") == has.get("reworks"), "%s %s" % (r, d2))
    r = save(OLD, STORE, dict(d, partRequests=PART))
    d3, _ = row("j-after-" + x)
    check("a storekeeper's part on the copy from when it was open: it lands, the job stays closed as it was (5)", landed(r)
          and d3["partRequests"] == PART and all(d3.get(f) == d2.get(f) for f in ("status", "outAt") + CLOSING), "%s %s" % (r, d3))
print(" A phone of the version before this one, which names what it changed and knows neither field")
c = job("j-pair")
must(NEXT, OWNER, back(c["done"][0], "still blows warm"))
for who, frm, change in ((STORE, "done", {"partRequests": PART}), (MECH, "ready", {"notes": "belt checked"}),
                         (SUP, "done", {"remark": "tomorrow"}), (MECH, "begun", {"completeAt": c["done"][0]["completeAt"]})):
    r = save(PAIR, who, dict(c[frm][0], **change), c[frm])
    d, _ = row("j-pair")
    check("%s, %s on an old copy: %s" % (who["role"], "/".join(change), "a finish of the first round is none (8)"
                                         if "completeAt" in change else "it lands, and the job stays open"),
          landed(r) and is_open(d) and not old_times(d, c["done"][0])
          and ("completeAt" in change or all(d[k] == v for k, v in change.items())), "%s %s" % (r, d))

print("\nSent back: the entry is the server's own (2)")
for who, signed in ((SUP, False), (OWNER, False), (SUP, True), (OWNER, True)):
    rid = "j-own-%s-%s" % (who["role"], signed)
    c = job(rid, signed=signed)
    was, _ = c["signed" if signed else "done"]
    before = S.now_ms()
    lie = back(was, "  still blows warm ", rid="rw-abc", at=1, by="u-nobody", crew=["u-nobody"], after=0, labourHours=99,
               closedAt=2, closedBy="u-nobody", verifiedAt=3, verifiedBy="u-nobody", startAt=4, completeAt=5, outAt=6,
               extra="x", **{"from": "open"})
    r = save(NEXT, who, lie)
    d, at = row(rid)
    e = (d.get("reworks") or [{}])[-1]
    check("the %s sends a job back that is %s: open, counted once" % (who["role"], "signed off" if signed else "closed"),
          landed(r) and is_open(d) and not any(d.get(f) for f in TIMES), "%s %s" % (r, d))
    want = dict({"id": "rw-abc", "reason": "still blows warm", "by": who["id"], "from": was["status"], "crew": [MECH["id"]],
                 "after": 2, "labourHours": 3}, **{f: was.get(f) for f in CLOSING + TIMES})
    check("  ...the entry has the phone's id and reason, and the card's own past for the rest",
          {k: v for k, v in e.items() if k != "at"} == want and before <= e.get("at", 0) <= S.now_ms(), e)
    check("  ...the photos, parts, notes and hours stay", all(d.get(f) == was.get(f) for f in (
        "beforePhotos", "afterPhotos", "partsUsed", "notes", "labourHours", "enterAt", "assignees")), d)
    must(NEXT, MECH, dict(d, status="in-progress", startAt=stamp(), notes="opened again"))
    d2, _ = row(rid)
    check("  ...and after the mechanic starts again: its start stands, the closing and the sign-off are still gone",
          is_open(d2) and d2["startAt"] and d2["startAt"] != was["startAt"] and d2["reworks"] == d["reworks"], d2)
c = job("j-why")
for why in ("", "   ", None, 7):
    before = row("j-why")
    r = save(NEXT, SUP, back(c["done"][0], why))
    check("without a reason (%r): refused" % (why,), reasons(r) == [NEEDS_WHY] and row("j-why") == before, r)
r = save(NEXT, SUP, back(c["done"][0], "w" * 300))
check("a reason of 300 letters is cut at 200", landed(r) and row("j-why")[0]["reworks"][0]["reason"] == "w" * 200, r)
c = job("j-id")
r = save(NEXT, SUP, back(c["done"][0], "leaks", rid='rw-"><b>'))
d, _ = row("j-id")
check("an id no record may have: the job is sent back all the same, under one of the server's", landed(r) and is_open(d)
      and d["reworks"][0]["reason"] == "leaks" and d["reworks"][0]["id"].startswith("rw-") and '"' not in d["reworks"][0]["id"], d)
c = job("j-both", signed=True)
one = dict(back(c["signed"][0], "leaks"), status="in-progress", startAt=stamp())
r = save(NEXT, OWNER, one)
d, _ = row("j-both")
check("sent back and started again before the phone had a signal: the new start stands", landed(r) and is_open(d)
      and d["startAt"] == one["startAt"], "%s %s" % (r, d))

print("\nThe same request twice counts once (4)")
for kind in (NEXT, PAIR, OLD):
    for how, send_back, frm in (("sent back", lambda d: back(d, "still blows warm"), "done"), ("the first app's", first_app, "done"),
                                ("signed off, then sent back", lambda d: back(d, "leaks"), "signed")):
        rid = "j-twice-%d-%s" % ((NEXT, PAIR, OLD).index(kind), secrets.token_hex(3))
        c = job(rid, signed=frm == "signed")
        w = wire(kind, send_back(c[frm][0]))
        push(OWNER, w)
        before = row(rid)
        time.sleep(0.003)
        r = push(OWNER, w)
        check("%s, %s: the second changes nothing" % (kind, how), landed(r) and is_open(before[0]) and row(rid) == before,
              "%s %s, was %s" % (r, row(rid), before))
        if send_back is first_app and kind is PAIR:
            continue                    # no app sends this, and nothing in it says which closing it is about
        must(NEXT, MECH, dict(before[0], status="in-progress", startAt=stamp(), notes="new compressor"))
        must(NEXT, SUP, dict(row(rid)[0], status="done", closedAt=stamp(), outAt=stamp(), afterPhotos=[A1, A2, A3]))
        again, _ = row(rid)
        shut = lambda d: all(d.get(f) == again.get(f) for f in ("status", "reworks", "reworkCount") + CLOSING + TIMES)
        r = push(OWNER, w)
        check("  ...and after the job was closed again, on a new photo: it stays closed", (landed(r) or reasons(r) == ["stale"])
              and shut(row(rid)[0]), "%s %s, was %s" % (r, row(rid)[0], again))
        if send_back is first_app and kind is NEXT:
            continue                    # the number of its sending is all that says it
        late = json.loads(w)
        late[0]["updatedAt"] = late[0]["data"]["updatedAt"] = stamp()
        late[0].pop("sending", None)
        r = S.push(late, OWNER)
        check("  ...nor does it open it from a phone whose clock is ahead", landed(r) and shut(row(rid)[0]),
              "%s %s, was %s" % (r, row(rid)[0], again))

print("\nNobody writes an entry or a count of their own (1)")
MADE_UP = {"reworks": [{"id": "rw-fake", "reason": "never", "by": "u-own", "at": 1}], "reworkCount": 9}
for kind in (NEXT, OLD):
    for who in (STORE, MECH, SUP):
        rid = "j-fake-%s-%s" % (who["role"], kind is NEXT)
        copy, _ = must(NEXT, SUP, {"id": rid, "busId": "b1", "problem": "horn", "status": "open", "assignees": [
            {"userId": MECH["id"]}], "beforePhotos": [B1], "afterPhotos": []})
        r = save(kind, who, dict(copy, notes="n", **MADE_UP))
        d, at = row(rid)
        check("on an open card, %s, %s: neither is there, and the note is" % (who["role"], kind), landed(r)
              and "reworks" not in d and "reworkCount" not in d and d["notes"] == "n" and at > _last[0], "%s %s" % (r, d))
    rid = "j-new-%s" % (kind is NEXT)
    r = save(kind, STORE, dict({"id": rid, "busId": "b1", "problem": "horn", "status": "open"}, **MADE_UP))
    check("on a new card, %s: the same" % kind, landed(r) and not set(MADE_UP) & set(row(rid)[0]), "%s %s" % (r, row(rid)))
    for who in (STORE, MECH):
        rid = "j-notyours-%s-%s" % (who["role"], kind is NEXT)
        c = job(rid)
        must(NEXT, SUP, back(c["done"][0], "leaks"))
        must(NEXT, SUP, dict(row(rid)[0], status="done", closedAt=stamp(), afterPhotos=[A1, A2, A3]))
        shut, _ = row(rid)
        r = save(kind, who, dict(back(shut, "leaks again"), notes="n"))
        d, _ = row(rid)
        check("a %s sending a closed job back, %s: it stays closed, one entry, and the note lands (5)" % (who["role"], kind),
              landed(r) and d["notes"] == "n" and d["reworks"] == shut["reworks"] and d["reworkCount"] == 1
              and all(d.get(f) == shut.get(f) for f in ("status",) + CLOSING), "%s %s" % (r, d))
c = job("j-notsigned", signed=True)
r = save(NEXT, STORE, dict(c["signed"][0], status="open"))
check("a storekeeper opening a signed-off one: refused, as ever", reasons(r) == [
    "only an owner or supervisor may re-open a verified job"] and row("j-notsigned") == c["signed"], r)
c = job("j-start")
r = save(NEXT, MECH, dict(c["ready"][0], status="in-progress", startAt=stamp()), c["new"])
d, _ = row("j-start")
check("a mechanic's Start on a copy from before the closing: the job stays closed (5)", landed(r)
      and all(d.get(f) == c["done"][0].get(f) for f in ("status",) + CLOSING), "%s %s" % (r, d))

print("\nThe first app's button (3)")
c = job("j-first")
must(OLD, SUP, first_app(c["done"][0]))
d, _ = row("j-first")
e = (d.get("reworks") or [{}])[-1]
check("an entry with no reason, and an id of the server's", e.get("reason") == "" and str(e.get("id")).startswith("rw-")
      and e.get("by") == SUP["id"] and e.get("closedAt") == c["done"][0]["closedAt"], d)
must(NEXT, SUP, dict(d, status="done", closedAt=stamp(), afterPhotos=[A1, A2, A3]))
r = save(OLD, OWNER, first_app(row("j-first")[0]))
d, _ = row("j-first")
check("a second time: two entries, counted twice, each after its own photos", landed(r) and is_open(d, 2)
      and [e["after"] for e in d["reworks"]] == [2, 3] and [e["by"] for e in d["reworks"]] == [SUP["id"], OWNER["id"]], d)
c = job("j-plain")
r = save(OLD, SUP, dict(c["done"][0], status="open", closedAt=None))
d, _ = row("j-plain")
check("an opening that says nothing of it is one as before, and counts for nothing", landed(r) and d["status"] == "open"
      and not d.get("reworks") and not d.get("reworkCount"), "%s %s" % (r, d))

print("\nThe closing that arrives late (6), and new photos to close on (7)")
c = job("j-close", closedAt=None)
w = wire(PAIR, dict(c["ready"][0], status="done", closedAt=c["done"][0]["closedAt"]), c["ready"])
must(NEXT, OWNER, back(c["done"][0], "leaks"))
r = push(SUP, w)
check("the first closing, sent again after the job was sent back: it stays open", landed(r) and is_open(row("j-close")[0]),
      "%s %s" % (r, row("j-close")))
now, _ = row("j-close")
for kind in (NEXT, OLD):
    r = save(kind, SUP, dict(now, status="done", closedAt=stamp()))
    check("a new closing on the old photos, %s: refused" % kind, reasons(r) == [NEEDS_PHOTOS]
          and row("j-close")[0] == now, r)
r = save(NEXT, SUP, dict(now, status="done", closedAt=stamp(), afterPhotos=[A1, A1, A2]))
check("  ...the same photo a second time is no new one", reasons(r) == [NEEDS_PHOTOS], r)
must(NEXT, MECH, dict(now, afterPhotos=[A1, A2, A3]))
bare = dict(row("j-close")[0], status="done", closedAt=stamp(), afterPhotos=[A1, A2])
r = save(OLD, SUP2, bare)
check("  ...with a new one the mechanic sent before it, though this phone has not heard of it: closed", landed(r)
      and row("j-close")[0]["status"] == "done" and row("j-close")[0]["closedBy"] == SUP2["id"], "%s %s" % (r, row("j-close")))
c = job("j-out", outside=True, externalVendor="Test Workshop", billPhotos=["/uploads/bill.jpg"])
must(NEXT, OWNER, back(c["done"][0], "leaks"))
r = save(NEXT, SUP, dict(row("j-out")[0], status="done", closedAt=stamp()))
check("a job at an outside workshop closes on its bill, as ever", landed(r) and row("j-out")[0]["status"] == "done", r)

print("\nTwo at once")
c = job("j-two")
theirs = wire(NEXT, back(c["done"][0], "the second to press", rid="rw-2"), c["done"])
must(NEXT, SUP, back(c["done"][0], "the first to press", rid="rw-1"))
r = push(SUP2, theirs)
d, at = row("j-two")
JOINED = "the first to press / %s: the second to press" % SUP2["name"]
check("both send it back: the first entry stands, counted once, and says what both of them found", landed(r) and is_open(d)
      and [(e["id"], e["by"], e["reason"]) for e in d["reworks"]] == [("rw-1", SUP["id"], JOINED)], "%s %s" % (r, d))
before = row("j-two")
r = push(SUP2, theirs)
check("  ...sent again, the answer having been lost: said once", landed(r) and row("j-two") == before, "%s %s" % (r, row("j-two")))
r = save(NEXT, SUP2, back(c["done"][0], "The First to Press", rid="rw-3"), c["done"])
check("  ...and the same words of another phone are not said twice", landed(r) and reason_of("j-two") == JOINED, row("j-two")[0])
r = save(NEXT, OWNER, back(c["done"][0], "leaks too", rid="rw-4"), c["done"])
check("  ...a third one joins as well", landed(r) and is_open(row("j-two")[0]) and reason_of("j-two") == JOINED + " / %s: leaks too" % OWNER["name"], row("j-two")[0])
r = save(NEXT, MECH, dict(row("j-two")[0], reworks=[dict(row("j-two")[0]["reworks"][0], id="rw-5", reason="it is fine")]))
check("  ...a mechanic says nothing there", reason_of("j-two") == JOINED + " / %s: leaks too" % OWNER["name"], "%s %s" % (r, row("j-two")[0]))
c = job("j-two-late")
theirs = wire(PAIR, back(c["done"][0], "the second to press"), c["done"])
must(NEXT, SUP, back(c["done"][0], "the first to press"))
must(NEXT, SUP, dict(row("j-two-late")[0], status="done", closedAt=stamp(), afterPhotos=[A1, A2, A3]))
shut, _ = row("j-two-late")
r = push(SUP2, theirs)
d, _ = row("j-two-late")
check("  ...and when the second comes after the job was closed again: it was about the first closing, so this one stays, and says it",
      landed(r) and d["reworkCount"] == 1 and all(d.get(f) == shut.get(f) for f in ("status",) + CLOSING)
      and d["reworks"] == [dict(shut["reworks"][0], reason=JOINED)], "%s %s" % (r, d))
c = job("j-sign-before")
theirs = wire(NEXT, back(c["done"][0], "leaks"), c["done"])
must(NEXT, OWNER, dict(c["done"][0], status="verified", verifiedBy=OWNER["id"], verifiedAt=stamp()))
r = push(SUP, theirs)
d, _ = row("j-sign-before")
check("a sign-off just before does not stop it, and is in the entry", landed(r) and is_open(d)
      and d["reworks"][0]["from"] == "verified" and d["reworks"][0]["verifiedBy"] == OWNER["id"], "%s %s" % (r, d))
for kind in (NEXT, OLD):
    rid = "j-sign-after-%s" % (kind is NEXT)
    c = job(rid)
    theirs = wire(kind, dict(c["done"][0], status="verified", verifiedBy=OWNER["id"], verifiedAt=stamp()), c["done"])
    must(NEXT, SUP, back(c["done"][0], "leaks"))
    r = push(OWNER, theirs)
    check("a sign-off just after, %s: refused, as ever" % kind, reasons(r) == [
        "a job must be closed before it can be signed off"] and is_open(row(rid)[0]), "%s %s" % (r, row(rid)))
c = job("j-note")
theirs = wire(NEXT, dict(c["done"][0], notes="pipe looks old", afterPhotos=[A1, A2, A3]), c["done"])
must(NEXT, SUP, back(c["done"][0], "leaks"))
r = push(MECH, theirs)
d, _ = row("j-note")
check("a mechanic's note and photo made meanwhile land beside it, the photo as one of the repair before", landed(r) and is_open(d) and d["notes"] == "pipe looks old"
      and A3 in d["afterPhotos"] and d["reworks"][0]["after"] == 3, "%s %s" % (r, d))

print("\nWhich repair a copy is about: how often it says the job was sent back")
A4, A5 = "/uploads/a4.jpg", "/uploads/a5.jpg"


def shut_again(copy, photos=(A3, A4), **kw):
    """The card as its phone has it after closing it once more: `photos` taken since, and a closing of its own."""
    return dict(copy, status="done", closedAt=stamp(), afterPhotos=copy["afterPhotos"] + list(photos), **kw)


def closed_once_more(d, was, who, sent, why):
    """Closed by `who` as they closed it, sent back once before with `why`, and the first closing is in the entry."""
    e = (d.get("reworks") or [{}])[0]
    return (d.get("status") == "done" and d.get("closedBy") == who["id"] and d.get("closedAt") == sent["closedAt"]
            and not d.get("verifiedAt") and not d.get("verifiedBy") and d.get("reworkCount") == len(d.get("reworks") or []) == 1
            and e.get("reason") == why and all(e.get(f) == was.get(f) for f in CLOSING + TIMES) and e.get("after") == 2
            and not old_times(d, was))


for signed in (False, True):
    rid = "j-again-%s" % signed
    c = job(rid, signed=signed)
    was = c["signed" if signed else "done"]
    sent = shut_again(back(was[0], "still blows warm"))
    w = wire(NEXT, sent, was)
    r = push(SUP2, w)
    d, _ = row(rid)
    check("no signal: a job %s is sent back, repaired and closed again on one phone. All of it stands" % (
        "signed off" if signed else "closed"), landed(r) and closed_once_more(d, was[0], SUP2, sent, "still blows warm"), "%s %s" % (r, d))
    r = push(SUP2, w)
    check("  ...once, though it is sent twice", landed(r) and row(rid)[0] == d, "%s %s" % (r, row(rid)[0]))
    f = log(rid)[0]["fields"]
    check("  ...and the change log says it", f.get("reworkCount") == [None, 1] and f.get("reworks") == [[], ["still blows warm"]], f)
c = job("j-again-old-photos")
r = save(NEXT, SUP, shut_again(back(c["done"][0], "leaks"), photos=[]), c["done"])
check("  ...with no photo since: refused, and nothing of it is stored", reasons(r) == [NEEDS_PHOTOS] and row("j-again-old-photos") == c["done"], r)
for photos in ((A3,), ()):
    rid = "j-again-first-%d" % len(photos)
    c = job(rid)
    sent = shut_again(first_app(c["done"][0]), photos=photos)
    r = save(OLD, SUP2, sent)
    d, _ = row(rid)
    check("the same from the first app%s" % ("" if photos else ", with no photo since: refused"),
          landed(r) and closed_once_more(d, c["done"][0], SUP2, sent, "") if photos else reasons(r) == [NEEDS_PHOTOS] and row(rid) == c["done"],
          "%s %s" % (r, d))
c = job("j-again-twice")
mid = shut_again(back(c["done"][0], "still blows warm", rid="rw-a"))
r = save(NEXT, SUP2, back(mid, "and now it leaks", rid="rw-b"), c["done"])
d, _ = row("j-again-twice")
e = (d.get("reworks") or [{}, {}])
check("no signal: sent back, closed again and sent back again. Both reasons stand, the second about that phone's own closing",
      landed(r) and is_open(d, 2) and [x.get("reason") for x in e] == ["still blows warm", "and now it leaks"]
      and [x.get("closedAt") for x in e] == [c["done"][0]["closedAt"], mid["closedAt"]] and [x.get("after") for x in e] == [2, 4]
      and [x.get("closedBy") for x in e] == [SUP["id"], SUP2["id"]], "%s %s" % (r, d))
c = job("j-again-own", closedAt=None)
with_done = dict(c["ready"][0], status="done", closedAt=stamp())
must(NEXT, OWNER, dict(row("j-again-own")[0], remark="owner"))
r = save(NEXT, SUP2, back(with_done, "forgot the filter"), c["ready"])
d, _ = row("j-again-own")
check("closed and sent back on a phone that has not heard that somebody else closed it too: the job is open, with the reason",
      landed(r) and is_open(d) and d["reworks"][0]["reason"] == "forgot the filter" and d["remark"] == "owner", "%s %s" % (r, d))

c = job("j-both-back")
theirs = shut_again(back(c["done"][0], "the second to press"))
must(NEXT, SUP, back(c["done"][0], "the first to press"))
must(NEXT, MECH, dict(row("j-both-back")[0], startAt=stamp()))
begun = row("j-both-back")[0]["startAt"]
r = save(NEXT, SUP2, theirs, c["done"])
d, _ = row("j-both-back")
check("sent back by two, and one has repaired and closed it since: the first entry stands, with both reasons, and so does that closing", landed(r)
      and [x["reason"] for x in d["reworks"]] == [JOINED] and d["status"] == "done" and d["closedBy"] == SUP2["id"]
      and d["closedAt"] == theirs["closedAt"] and d["startAt"] == begun, "%s %s" % (r, d))

for kind in (NEXT, OLD):
    k = kind is NEXT
    c = job("j-late-finish-%s" % k, closedAt=None)
    must(NEXT, OWNER, back(c["done"][0], "leaks"))
    r = save(kind, MECH, dict(c["begun"][0], completeAt=stamp(), afterPhotos=[A1, A2, A3, A4], notes="done at the pit"), c["begun"])
    d, _ = row("j-late-finish-%s" % k)
    check("a finish from a phone that had not heard, %s: the job is not finished, its note and photos are there" % kind, landed(r)
          and is_open(d) and not any(d.get(f) for f in TIMES) and d["notes"] == "done at the pit" and A4 in d["afterPhotos"], "%s %s" % (r, d))
    r = save(NEXT, SUP, dict(d, status="done", closedAt=stamp()))
    check("  ...and they are photos of the repair before: nobody closes on them", reasons(r) == [NEEDS_PHOTOS], r)
    must(NEXT, MECH, dict(d, afterPhotos=d["afterPhotos"] + [A5]))
    r = save(NEXT, SUP, dict(row("j-late-finish-%s" % k)[0], status="done", closedAt=stamp()))
    check("  ...but on one taken since", landed(r), r)

    c = job("j-late-close-%s" % k)
    must(NEXT, OWNER, back(c["done"][0], "leaks"))
    r = save(kind, SUP2, dict(c["ready"][0], status="done", closedAt=stamp(), labourHours=5, afterPhotos=[A1, A2, A3]), c["ready"])
    d, _ = row("j-late-close-%s" % k)
    check("a closing from a phone that had not heard, %s: the job stays open, its photo is of the repair before" % kind, landed(r)
          and is_open(d) and A3 in d["afterPhotos"] and d["reworks"][0]["after"] == 3 and d["labourHours"] == 5, "%s %s" % (r, d))

    c = job("j-late-sign-%s" % k)
    must(NEXT, SUP, back(c["done"][0], "leaks"))
    must(NEXT, SUP, shut_again(row("j-late-sign-%s" % k)[0]))
    shut, _ = row("j-late-sign-%s" % k)
    r = save(kind, OWNER, dict(c["done"][0], status="verified", verifiedBy=OWNER["id"], verifiedAt=stamp(), remark="fine"), c["done"])
    d, _ = row("j-late-sign-%s" % k)
    check("a sign-off of the first closing after the job was sent back and closed again, %s: the new closing is not signed" % kind,
          landed(r) and d["remark"] == "fine" and all(d.get(f) == shut.get(f) for f in ("status", "reworks") + CLOSING), "%s %s" % (r, d))

    for signed in (False, True):
        rid = "j-late-second-%s-%s" % (k, signed)
        c = job(rid, signed=signed)
        r = save(kind, SUP2, dict(c["ready"][0], status="done", closedAt=stamp(), remark="late"), c["ready"])
        d, was = row(rid)[0], c["signed" if signed else "done"][0]
        check("a second closing that comes late, on a job %s, %s: the first stands, with its time%s" % (
            "signed off" if signed else "closed", kind, " and the signature" if signed else ""), landed(r) and d["remark"] == "late"
              and all(d.get(f) == was.get(f) for f in ("status",) + CLOSING), "%s %s, was %s" % (r, d, was))

c = job("j-clock")
must(NEXT, OWNER, back(c["done"][0], "leaks"))
mine = [x["data"] for x in S.pull(0, actor=dict(MECH))["records"] if x["store"] == "jobcards" and x["id"] == "j-clock"][0]
early = stamp() - 5 * 3600 * 1000
r = save(NEXT, MECH, dict(mine, startAt=early))
r2 = save(NEXT, MECH, dict(row("j-clock")[0], completeAt=early + 60000, afterPhotos=[A1, A2, A3]))
r3 = save(NEXT, SUP, dict(row("j-clock")[0], status="done", closedAt=early + 120000))
d, _ = row("j-clock")
check("whoever has heard works on it as on any job, though their clock is five hours slow", landed(r) and landed(r2) and landed(r3)
      and d["startAt"] == early and d["completeAt"] == early + 60000 and d["status"] == "done" and d["closedAt"] == early + 120000, "%s %s %s %s" % (r, r2, r3, d))

print("\nThe change log, and who is sent it")
c = job("j-log")
n = len(log("j-log"))
w = wire(NEXT, back(c["done"][0], "still blows warm"))
push(SUP, w)
push(SUP, w)
rows = log("j-log")
f = rows[0]["fields"]
check("one line, by who sent it back, with the reason and the count", len(rows) == n + 1 and rows[0]["by"] == SUP["id"]
      and f.get("reworks") == [[], ["still blows warm"]] and f.get("reworkCount") == [None, 1]
      and f.get("status") == ["done", "open"], rows[0])
c = job("j-log-first")
must(OLD, SUP, first_app(c["done"][0]))
f = log("j-log-first")[0]["fields"]
check("from the first app: the count, and no empty reason", "reworks" not in f and f.get("reworkCount") == [None, 1], f)
must(NEXT, OWNER, dict(row("j-log")[0], _deleted=True))
check("a card deleted afterwards says its reasons, and nothing of how the list is kept",
      log("j-log")[0]["fields"].get("reworks") == [["still blows warm"], []], log("j-log")[0]["fields"])
seen = {who["role"]: [r["data"].get("reworks") for r in S.pull(0, actor=dict(who))["records"]
                      if r["store"] == "jobcards" and r["id"] == "j-note"]
        for who in (OWNER, SUP, STORE, MECH, dict(MECH, id="u-m9"), {"id": "u-dr", "role": "driver"},
                    {"id": "u-of", "role": "office"}) if who["id"] != "u-m9"}
other = [r["id"] for r in S.pull(0, actor=dict(MECH, id="u-m9"))["records"] if r["store"] == "jobcards"]
check("the entry goes where the card goes, and nowhere else", all(seen[r] and seen[r][0] for r in (
    "owner", "supervisor", "store", "mechanic")) and not seen["driver"] and not seen["office"] and not other, "%s %s" % (seen, other))

print("\n%s" % ("FAILED: %d" % len(FAILS) if FAILS else "ok, rework"))
sys.exit(1 if FAILS else 0)
