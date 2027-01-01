#!/usr/bin/env python3
"""An Inbox row put away for seven days is the office's alone, and never a gate check or a driver's report.

docs/v2/plan/saathi-next-follow-up-ui.md section 2; contract 4.4 (`meta`) and 4.7. One small record for each Inbox row
that was put away, in the settings store, keyed `away:` and the row's id. It hides that row on the phones of everybody
with an Inbox, so what it may be about, for how long, and by whom, is the server's to say, whatever a phone sends.

What must hold (the numbers are the plan's rules), with base and touched, without them, and from a phone that made the
record itself and has no base for it:
  - an older phone neither loses nor brings back anything: its copy of a row that was brought back since, sent once more,
    puts nothing away, and the garage's settings are untouched by any of this;
  - (1) a gate check that waits and a driver's report are refused, whatever the rest of the record says; so is a kind the
    plan does not name, and a delete;
  - (2) the same tap twice is one: nothing is refused, and the seven days do not start again;
  - (3) who, when and until when are the server's;
  - (4) nobody but the owner and the supervisors is sent one, and nobody at all once it is eight days old;
  - of two people the later one stands, with their name;
  - the change log says what was put away, until when and by whom, in words a person can read.

Drives push() and pull() against a throwaway SQLite file.

    /usr/bin/python3 test_away.py
"""
import json
import os
import secrets
import sys
import tempfile

os.environ["DB_PATH"] = tempfile.mktemp(suffix=".db")
os.environ.pop("ENABLE_DEMO_SEED", None)
# The crew hazri has not begun here: its eight-day clock jump below would otherwise store eight nights, which a new
# phone is sent, and the rows counted at the end are the away rows (crew-hazri-contract.md §2, "The first night").
os.environ["HAZRI_FIRST_NIGHT"] = "2999-01-01"
for _k in ("DATABASE_URL", "TURSO_URL", "TURSO_DATABASE_URL"):
    os.environ.pop(_k, None)
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import sync_server as S  # noqa: E402

FAILS = []
OWNER = {"id": "u-own", "role": "owner", "name": "Test Owner"}
SUP = {"id": "u-sup", "role": "supervisor", "name": "Test Supervisor"}
OTHERS = [{"id": "u-" + r, "role": r} for r in ("store", "mechanic", "crewmanager", "office", "driver", "conductor")]
DAY = 86400000
NOT_THESE = "a gate check or a driver's report cannot be put away"
ONLY_GARAGE = "only the garage settings are shared"
NO_DELETE = "an Inbox row is brought back, not deleted"
LATER = [0]                     # how far the server's clock has moved on
_clock = S.now_ms
S.now_ms = lambda: _clock() + LATER[0]


def check(label, cond, detail=""):
    print("  %s  %s" % ("ok " if cond else "FAIL", label))
    if not cond:
        if detail:
            print("        " + str(detail)[:900])
        FAILS.append(label)


_last = [0]


def stamp():
    _last[0] = max(_last[0] + 3, S.now_ms())
    return _last[0]


def row(rid):
    """(the record, its stamp, its rev), or ({}, 0, 0)."""
    c = S.db()
    try:
        got = c.execute("SELECT data, updatedAt, rev FROM records WHERE store='meta' AND id=?", (rid,)).fetchone()
    finally:
        c.close()
    return (json.loads(got[0]), got[1], got[2]) if got else ({}, 0, 0)


def _bare(d):
    return {k: v for k, v in d.items() if k not in S._META}


def changed(copy, sent):
    gone = object()
    return sorted(k for k in set(copy) | set(sent) if k not in S._META and copy.get(k, gone) != sent.get(k, gone))


NEXT, PAIR, NEW, OLD = "Next", "base and touched alone", "a base of 0", "neither"
KINDS = (NEXT, PAIR, NEW, OLD)
_no = [0]


def wire(kind, rec, frm=None, upd=None):
    """The bytes of one save. `frm` is the (copy, stamp) it was made from: what is stored, when none is given."""
    copy, base = frm or row(rec["key"])[:2]
    upd = upd or stamp()
    r = {"store": "meta", "id": rec["key"], "data": dict(rec, updatedAt=upd), "updatedAt": upd}
    if kind == NEW:
        r.update(base=0, touched=changed({}, rec))
    elif kind != OLD:
        r.update(base=base, touched=changed(copy, rec))
    if kind == NEXT:
        _no[0] += 1
        r["sending"] = {"id": ["page1", _no[0]]}
    return json.dumps([r])


def push(actor, w):
    LATER[0] += 50                          # a push takes a moment
    return S.push(json.loads(w), actor)


def reasons(r):
    return [x.get("reason") for x in r["refused"]]


def landed(r):
    return r["applied"] == 1 and not r["refused"]


def put(row_id, who, was=(), copy=None, **kw):
    """What next/screens/inbox.js writes: the copy this phone has, and the press on it."""
    now = stamp()
    return dict(copy or {}, **dict({
        "key": "away:" + row_id, "kind": row_id.split(":")[0], "row": row_id, "state": "away",
        "was": list(was) if isinstance(was, tuple) else was, "until": now + 7 * DAY, "tap": "t-" + secrets.token_hex(4), "at": now,
        "by": who["id"]}, **kw))


def back(copy, who):
    return dict(copy, state="back", tap="t-" + secrets.token_hex(4), at=stamp(), by=who["id"])


def is_away(d):
    """As the Inbox reads it, its numbers aside."""
    return d.get("state") == "away" and (d.get("until") or 0) > S.now_ms()


S.bootstrap()
GARAGE = {"key": "garage", "name": "Test Garage", "labourRate": 400, "lateCutoff": "09:30", "lat": 26.9, "lng": 75.7,
          "radiusM": 200, "locSet": True, "policyInsurer": {"P-1": "in-1"}}
assert landed(push(OWNER, wire(OLD, GARAGE)))
garage = row("garage")

print("An older phone, which knows nothing of these records and has one all the same, from a pull")
for kind in KINDS:
    rid = "away:verifyJob:j-old-%d" % KINDS.index(kind)
    push(OWNER, wire(NEXT, put(rid[5:], OWNER, [5])))
    had = row(rid)
    assert is_away(had[0]), had
    push(SUP, wire(NEXT, back(had[0], SUP)))
    r = push(OWNER, wire(kind, had[0], ({}, 0) if kind == NEW else ({"key": rid}, had[1]), upd=had[1] if kind == OLD else None))
    d = row(rid)[0]
    check("its copy once more, after the row was brought back (%s): it stays in the Inbox, and nothing is refused" % kind,
          landed(r) and d["state"] == "back" and d["by"] == SUP["id"], "%s %s" % (r, d))
    bare = {k: v for k, v in had[0].items() if k != "taps"}
    r = push(OWNER, wire(kind, bare, (bare, had[1])))
    check("  ...nor without the list the server keeps in it, on a clock that runs ahead", landed(r)
          and row(rid)[0]["state"] == "back" and len(row(rid)[0].get("taps") or []) == 2, "%s %s" % (r, row(rid)[0]))
r = push(SUP, wire(OLD, dict(garage[0], labourRate=450)))
check("the garage's settings are saved as ever, and lost nothing to any of it", landed(r)
      and _bare(row("garage")[0]) == dict(GARAGE, labourRate=450), row("garage")[0])

print("\nNever a gate check or a driver's report (1)")
for kind in KINDS:
    for what, row_id in (("a gate check that waits", "gateDecide:gc-1"), ("a driver's report", "unsafe:dr-1")):
        r = push(OWNER, wire(kind, put(row_id, OWNER)))
        check("%s, %s: refused, and nothing is kept" % (what, kind), reasons(r) == [NOT_THESE]
              and not row("away:" + row_id)[1], r)
    r = push(OWNER, wire(kind, put("gateDecide:gc-1", OWNER, kind="stock", row="stock:au-1/p-1", _deleted=False)))
    check("  ...called something else in the record: the key says what it is, %s" % kind, reasons(r) == [NOT_THESE]
          and not row("away:gateDecide:gc-1")[1], r)
r = push(OWNER, wire(NEXT, dict(put("unsafe:dr-1", OWNER), state="back")))
check("nor is one brought back that never was away", reasons(r) == [NOT_THESE], r)
r = push(OWNER, wire(NEXT, put("busPaper:b-1/Fitness", OWNER, [0], kind="gateDecide", row="gateDecide:gc-1")))
d = row("away:busPaper:b-1/Fitness")[0]
check("a paper's record that calls itself a gate check is the paper's", landed(r) and d["kind"] == "busPaper"
      and d["row"] == "busPaper:b-1/Fitness", d)
for row_id in ("claim:inc-1", "insurance:b-1", "quietClaim:inc-1", "notClaim:inc-1", "Unsafe:dr-1", " unsafe:dr-1", "unsafe", "stock", ""):
    r = push(OWNER, wire(NEXT, put(row_id, OWNER)))
    check("a kind the plan does not name (%r): %s" % (row_id, "refused as a report" if row_id == "unsafe" else
                                                      "as any other key of this store"),
          reasons(r) == [NOT_THESE if row_id == "unsafe" else ONLY_GARAGE], r)
for rid in ("seeded", "away", "awayx:stock:a/b"):
    r = push(OWNER, wire(OLD, {"key": rid, "value": True}))
    check("a record of a phone's own (%s) is still its own" % rid, reasons(r) == [ONLY_GARAGE], r)
OWN = "parts you took yourself are for somebody else to put away"
for kind in KINDS:
    r = push(SUP, wire(kind, put("pilferage:" + SUP["id"], SUP, [7])))
    check("a supervisor and the parts they took themselves, %s: refused, and nothing is kept" % kind, reasons(r) == [OWN]
          and not row("away:pilferage:" + SUP["id"])[1], r)
check("  ...another's row is theirs to put away", landed(push(SUP, wire(NEXT, put("pilferage:u-other", SUP, [7])))), "")
check("  ...and the owner puts away any, their own too", landed(push(OWNER, wire(NEXT, put("pilferage:" + SUP["id"], OWNER, [7]))))
      and landed(push(OWNER, wire(NEXT, put("pilferage:" + OWNER["id"], OWNER, [7])))), "")
check("  ...which the supervisor may bring back", landed(push(SUP, wire(NEXT, dict(put("pilferage:" + SUP["id"], SUP, [7], tap="t-back"), state="back"))))
      and row("away:pilferage:" + SUP["id"])[0]["state"] == "back", row("away:pilferage:" + SUP["id"])[0])
before = row("away:busPaper:b-1/Fitness")
for kind in KINDS:
    r = push(OWNER, wire(kind, dict(d, _deleted=True)))
    check("a delete, %s: refused, and the record is as it was" % kind, reasons(r) == [NO_DELETE]
          and row("away:busPaper:b-1/Fitness") == before, r)
for who in OTHERS:
    r = push(who, wire(OLD, put("seat:b-1", who, [20261225, 1])))
    check("%s has no Inbox to put anything away from" % who["role"], reasons(r) == ["role may not write this store"], r)

print("\nThe same tap twice, its answer lost (2)")
for kind in KINDS:
    row_id = "challan:MP09%d" % KINDS.index(kind)
    w = wire(kind, put(row_id, OWNER, [2, 1500]))
    r = push(OWNER, w)
    first = row("away:" + row_id)
    check("put away, %s" % kind, landed(r) and is_away(first[0]) and first[0]["was"] == [2, 1500], "%s %s" % (r, first))
    LATER[0] += DAY
    r = push(OWNER, w)
    check("  ...the same bytes a day later: nothing refused, and the seven days do not start again", landed(r)
          and row("away:" + row_id) == first, "%s %s, was %s" % (r, row("away:" + row_id), first))
    late = json.loads(w)
    late[0].pop("sending", None)
    late[0]["updatedAt"] = late[0]["data"]["updatedAt"] = stamp()
    r = S.push(late, OWNER)
    now = row("away:" + row_id)
    check("  ...nor when the phone stamps it anew: it is sent the record as it stands", landed(r)
          and _bare(now[0]) == _bare(first[0])
          and now[1] > late[0]["updatedAt"], "%s %s, was %s" % (r, now, first))
    push(SUP, wire(NEXT, back(now[0], SUP)))
    r = push(OWNER, w)
    check("  ...and after somebody brought it back: it stays in the Inbox", landed(r)
          and row("away:" + row_id)[0]["state"] == "back", "%s %s" % (r, row("away:" + row_id)))
    r = push(OWNER, wire(kind, put(row_id, OWNER, [3, 2500], copy=row("away:" + row_id)[0])))
    now = row("away:" + row_id)[0]
    check("  ...a new tap puts it away again, seven days from now, with the numbers of today", landed(r) and is_away(now)
          and now["until"] == now["at"] + 7 * DAY and now["until"] > first[0]["until"] and now["was"] == [3, 2500], now)

print("\nWho, when and until when are the server's (3)")
for kind in KINDS:
    row_id = "seat:b-%d" % KINDS.index(kind)
    t0 = S.now_ms()
    r = push(SUP, wire(kind, put(row_id, SUP, [20261225, 1, 7, 8], by="u-own", at=5, until=t0 + 70 * DAY, taps=["t-1"] * 50,
                                 extra="x", tap="t" * 500)))
    d, at, _ = row("away:" + row_id)
    check("a phone that names somebody else and seventy days, %s" % kind, landed(r) and d["by"] == SUP["id"]
          and t0 <= d["at"] <= S.now_ms() and d["until"] == d["at"] + 7 * DAY, d)
    check("  ...three numbers at most, its own tap only, and nothing else of what it sent", d["was"] == [20261225, 1, 7]
          and set(d) - set(S._META) == {"key", "kind", "row", "state", "tap", "taps", "was", "at", "by", "until"}
          and len(d["taps"]) == 1 and len(d["tap"]) < 100 and len(json.dumps(d)) < 700, d)
    check("  ...stamped above its own save, so that it hears of it", at > _last[0], "%s, sent at %s" % (at, _last[0]))
for was, want in (([None, "x", 4], [0, 0, 4]), ("5", []), (None, []), ([True, 1e300, "7"], [0, 0, 7]), ({"a": 1}, [])):
    r = push(SUP, wire(NEXT, put("challan:ODD", SUP, copy=row("away:challan:ODD")[0], was=was)))
    check("numbers that are none are 0, in their place: %r" % (was,), landed(r) and row("away:challan:ODD")[0]["was"] == want,
          row("away:challan:ODD")[0])
for state in ("gone", None, True, ["away"]):
    r = push(SUP, wire(NEXT, put("challan:ODD", SUP, copy=row("away:challan:ODD")[0], state=state)))
    check("a state that is neither (%r) hides nothing" % (state,), landed(r) and row("away:challan:ODD")[0]["state"] == "back",
          row("away:challan:ODD")[0])
odd = "busPaper:b-'7'/Road <tax>"
r = push(OWNER, wire(NEXT, put(odd, OWNER, [1], key="away:busPaper:b-_7_/Road _tax_")))
d = row("away:busPaper:b-_7_/Road _tax_")[0]
check("a row whose id has letters no record id may have: its key without them, its own id beside it", landed(r)
      and d["row"] == odd, "%s %s" % (r, d))
long = "busPaper:b-1/" + "\u0915" * 300
key = ("away:" + long)[:190]
r = push(OWNER, wire(NEXT, put(long, OWNER, [1], key=key)))
check("a row with a long name in it: the key is cut, and says the same paper", landed(r) and row(key)[0]["kind"] == "busPaper"
      and row(key)[0]["row"] == long, "%s %s" % (r, row(key)[0]))

print("\nTwo people")
for kind in KINDS:
    for n, when in enumerate(("the one pressed last arrives last", "the one pressed first arrives last, from a phone without signal")):
        row_id = "breakdown:b-two-%d-%d" % (n, KINDS.index(kind))
        two = [(who, wire(kind, put(row_id, who, [was]))) for who, was in ((OWNER, 3), (SUP, 4))]
        for who, w in two[::-1] if n else two:
            r = push(who, w)
        d = row("away:" + row_id)[0]
        check("both put it away, %s, %s: that one stands, with their name" % (kind, when), landed(r) and is_away(d)
              and d["by"] == who["id"] and d["was"] == [3 if n else 4] and len(d["taps"]) == 2, "%s %s" % (r, d))
        r = push(*two[n])
        check("  ...and the other, sent again, changes nothing", landed(r) and _bare(row("away:" + row_id)[0]) == _bare(d),
              "%s %s" % (r, row("away:" + row_id)[0]))
rid = "away:breakdown:b-unseen"
push(OWNER, wire(NEXT, put(rid[5:], OWNER, [3])))
mine = row(rid)
push(SUP, wire(NEXT, back(mine[0], SUP)))
for kind in (NEXT, PAIR):
    r = push(OWNER, wire(kind, put(rid[5:], OWNER, [4], copy=mine[0]), mine[:2]))
    d = row(rid)[0]
    check("put away again on a copy that says so already, brought back meanwhile by somebody this phone has not heard of, %s: "
          "it is away" % kind, landed(r) and is_away(d) and d["was"] == [4] and d["by"] == OWNER["id"], "%s %s" % (r, d))
    push(SUP, wire(NEXT, back(d, SUP)))
rid = "away:breakdown:b-many"
for i in range(14):
    push(OWNER, wire(NEXT, put(rid[5:], OWNER, [i], copy=row(rid)[0])))
d = row(rid)[0]
check("of fourteen taps the last ten are kept, the last one last", len(d["taps"]) == 10 and d["taps"][-1] == d["tap"]
      and len(set(d["taps"])) == 10, d)

print("\nWho is sent one (4)")


def seen(who, since=0):
    out = {}
    while True:
        p = S.pull(since, actor=dict(who))
        out.update({r["id"]: r["data"] for r in p["records"] if r["store"] == "meta"})
        if not p.get("more"):
            return out
        since = p["maxRev"]


push(OWNER, wire(NEXT, put("pilferage:u-st", OWNER, [4])))
for who in (OWNER, SUP):
    got = seen(who)
    check("the %s has it" % who["role"], got.get("away:pilferage:u-st", {}).get("state") == "away" and "garage" in got, sorted(got))
for who in OTHERS:
    got = seen(who)
    check("%s has the garage's settings and no other row" % who["role"], sorted(got) == ["garage"], sorted(got))
# pull() leaves them out of its query and redact_for() is the boundary behind it, so each is asked by itself.
fresh = row("away:pilferage:u-st")[0]


def let(d, rid=None):
    return [w["role"] for w in [OWNER, SUP] + OTHERS if S.redact_for(w, dict({"store": "meta", "data": d}, **({"id": rid} if rid else {})))]


check("the rule behind the query says the same, with the record's id and without", let(fresh, fresh["key"]) == ["owner", "supervisor"]
      == let(fresh), let(fresh))
check("  ...of one eight days old, of one from another clock's year 1970 and of one with no time at all: nobody",
      not any(let(d) for d in (dict(fresh, at=S.now_ms() - 8 * DAY - 1), dict(fresh, at=5), dict(fresh, at=None))), "")
check("  ...and of the garage's settings: everybody, by either name", len(let({"key": "garage", "name": "x"})) == 8
      == len(let({"name": "x"}, "garage")) == len(let({"name": "x"})), let({"name": "x"}))
LATER[0] += 8 * DAY - 60000
check("a minute before its eight days are over, the owner still has it", "away:pilferage:u-st" in seen(OWNER), "")
LATER[0] += 120000
for who in (OWNER, SUP):
    check("a minute after, the %s has the settings alone" % who["role"], sorted(seen(who)) == ["garage"], sorted(seen(who)))
sql = []
_page = S._pull_page
S._pull_page = lambda c, since, top, limit, gap, args: (lambda out: (sql.append(len(out[0])), out)[1])(_page(c, since, top, limit, gap, args))
seen(OWNER)
S._pull_page = _page
check("  ...and none of the old ones is read for a new phone", sum(sql) <= 2, "%s rows read" % sum(sql))

print("\nThe change log")


def log(rid):
    return S.read_changelog(store="meta", rid=rid)["rows"]


for row_id, about in (("verifyJob:j-1", {"jobId": "j-1"}), ("stock:au-1/p-1", {"partId": "p-1"}), ("pilferage:u-9", {"userId": "u-9"}),
                      ("challan:MP09AB1234", {"regNo": "MP09AB1234"}), ("busPaper:b-1/Road tax", {"busId": "b-1", "type": "Road tax"}),
                      ("crewPaper:d-1/license", {"crewId": "d-1", "type": "license"}), ("breakdown:b-1", {"busId": "b-1"}),
                      ("seat:b-log", {"busId": "b-log"}), ("outsideUnit:gp-1", {"passId": "gp-1"}), ("oldBill:pu-1", {"billId": "pu-1"})):
    rid = "away:" + row_id
    w = wire(NEXT, put(row_id, OWNER, [1], tap="t-log"))
    push(OWNER, w)
    push(OWNER, w)
    late = json.loads(w)
    late[0].pop("sending")
    late[0]["updatedAt"] = late[0]["data"]["updatedAt"] = stamp()
    S.push(late, OWNER)
    rows, d = log(rid), row(rid)[0]
    check("%s: one line, what it is about, away and until when" % row_id, len(rows) == 1 and rows[0]["action"] == "add"
          and rows[0]["by"] == OWNER["id"] and rows[0]["about"] == dict(about, kind=row_id.split(":")[0])
          and rows[0]["fields"] == {"state": [None, "away"], "until": [None, d["until"]]}, rows)
push(SUP, wire(NEXT, back(row(rid)[0], SUP)))
rows = log(rid)
check("brought back: a line of its own, by whoever did it, and nothing else in it", len(rows) == 2 and rows[0]["by"] == SUP["id"]
      and rows[0]["action"] == "edit" and rows[0]["fields"] == {"state": ["away", "back"]}, rows[0])
rows = log("garage")
check("the garage's settings say what they always said", rows and rows[0]["fields"] == {"labourRate": [400, 450]}, rows[:1])

print("\n%s" % ("FAILED: %d" % len(FAILS) if FAILS else "ok, away"))
sys.exit(1 if FAILS else 0)
