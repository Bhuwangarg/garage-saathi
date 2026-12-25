"""Server rules for the gate check (departure checklist).

The driver fills in and releases their own bus's check; a failed check goes to
the office, and only the owner or a supervisor decides go/hold, with a reason.
Nobody deletes a check or rewrites who did it.

Run: python3 test_gatecheck.py
"""
import copy
import json
import os
import subprocess
import tempfile

_tmp = tempfile.mkdtemp(prefix="gs-gate-")
os.environ["DB_PATH"] = os.path.join(_tmp, "test.db")
os.environ.pop("TURSO_URL", None)
os.environ.pop("TURSO_DATABASE_URL", None)

import sync_server as S  # noqa: E402

fails = []


def check(name, cond):
    print(("  ok  " if cond else " FAIL ") + name)
    if not cond:
        fails.append(name)


OWNER = {"id": "u-owner", "role": "owner"}
SUPER = {"id": "u-sup", "role": "supervisor"}
CREWM = {"id": "u-crewm", "role": "crewmanager"}
DRV = {"id": "u-drvA", "role": "driver"}
DRV2 = {"id": "u-drvB", "role": "driver"}
STORE = {"id": "u-store", "role": "store"}

_t = [S.now_ms()]


def push(actor, store, data):
    _t[0] += 10
    return S.push([{"store": store, "id": data["id"], "updatedAt": _t[0], "data": copy.deepcopy(data)}], actor)


def stored(rid):
    c = S.db()
    r = c.execute("SELECT data FROM records WHERE store='gatechecks' AND id=?", (rid,)).fetchone()
    c.close()
    return json.loads(r[0]) if r else None


# The two items lists must not drift.
js = json.loads(subprocess.check_output(
    ["node", "-e", "console.log(JSON.stringify(require('./gate.js').GATE_ITEMS))"]).decode())
check("gate.js and the server list the same items", [(i["k"], i["photo"]) for i in js] == S.GATE_ITEMS)

# Crew records the server resolves logins to.
push(SUPER, "drivers", {"id": "d-A", "name": "Driver A", "userId": "u-drvA", "busId": "bus-1"})
push(SUPER, "drivers", {"id": "d-B", "name": "Driver B", "userId": "u-drvB", "busId": "bus-2"})


def all_pass():
    return {k: {"ok": True, "photo": "u/x.jpg" if p else ""} for k, p in S.GATE_ITEMS}


base = {"id": "gc-1", "busId": "bus-1", "regNo": "RJ09PA6141", "driverId": "d-A", "driverName": "Driver A",
        "startedAt": S.now_ms() - 1000, "date": "2026-10-05", "selfie": "u/self.jpg", "faceVerified": True,
        "lat": 26.9, "lng": 75.8, "onDutyBoard": True, "status": "open", "items": {}}

# Starting a check.
check("store login cannot write gate checks", push(STORE, "gatechecks", base)["rejected"] == 1)
check("crew manager cannot write gate checks", push(CREWM, "gatechecks", base)["rejected"] == 1)
# An owner or supervisor CAN start a round now -- the owner's decision of
# 4 Nov 2026 (DECISIONS.md section 12), because drivers have logins and do not
# use them. On its OWN id: this used to be refused, so it left nothing behind and
# the driver's create below could reuse `gc-1`. Now it lands, and reusing the id
# made the driver's "create" an amend that tripped GATE_FIXED -- which is how
# this test caught my change rather than my change breaking this test.
check("an owner CAN start a round, naming the driver taking the bus out",
      push(OWNER, "gatechecks", dict(base, id="gc-own"))["applied"] == 1)
check("  ...and the record says the OWNER did it, not the driver",
      stored("gc-own")["userId"] == "u-owner")
check("  ...while still naming the driver", stored("gc-own")["driverId"] == "d-A")
check("a round naming a driver crewed to another bus is refused",
      push(OWNER, "gatechecks", dict(base, id="gc-wrongbus", driverId="d-B"))["rejected"] == 1)
check("a round naming nobody is refused",
      push(OWNER, "gatechecks", dict(base, id="gc-nodrv", driverId=""))["rejected"] == 1)
check("another driver cannot start my check", push(DRV2, "gatechecks", base)["rejected"] == 1)
check("a driver cannot start a check for a bus that is not theirs",
      push(DRV, "gatechecks", dict(base, id="gc-x", busId="bus-2"))["rejected"] == 1)
check("a check must start open", push(DRV, "gatechecks", dict(base, id="gc-y", status="released"))["rejected"] == 1)
check("the driver starts their own check", push(DRV, "gatechecks", base)["applied"] == 1)
check("userId is stamped from the token", stored("gc-1")["userId"] == "u-drvA")
# What the server writes on a check, a phone cannot start one with: v1 shows the past decisions as the check's history.
for who, actor in (("the driver", DRV), ("a supervisor", SUPER)):
    made_up = dict(base, id="gc-made-up-" + actor["id"], sentAt=5, releasedAt=6,
                   pastDecisions=[{"by": "u-owner", "verdict": "go", "reason": "AC is fine", "at": 5}])
    check("%s starts a check with an owner's go on it that nobody gave, sent and released: none of it is stored" % who,
          push(actor, "gatechecks", made_up)["applied"] == 1
          and not {"sentAt", "releasedAt", "pastDecisions"} & set(stored(made_up["id"])))
# Both apps leave userId to the server, so until the phone has pulled its start back the next save has none.
early = dict(base, id="gc-early")
push(DRV, "gatechecks", early)
check("the driver passes an item before the phone has pulled the start back",
      push(DRV, "gatechecks", dict(early, items={"water": {"ok": True}}))["applied"] == 1
      and stored("gc-early")["userId"] == "u-drvA" and stored("gc-early")["items"] == {"water": {"ok": True}})
check("...but cannot make it somebody else's check",
      push(DRV, "gatechecks", dict(stored("gc-early"), userId="u-drvB"))["rejected"] == 1)
check("...nor nobody's", push(DRV, "gatechecks", dict(stored("gc-early"), userId=None))["rejected"] == 1)

# Filling and releasing.
cur = dict(stored("gc-1"))
half = dict(cur, items={"ac": {"ok": True, "photo": "u/ac.jpg"}})
check("the driver saves progress", push(DRV, "gatechecks", half)["applied"] == 1)
check("a driver can name the service", push(DRV, "gatechecks", dict(half, serviceId="125291", serviceNo="MHLMEERUT-JAIPUR-0930PM"))["applied"] == 1)
half = dict(stored("gc-1"))
check("a service id with markup is refused", push(DRV, "gatechecks", dict(half, serviceId='"><x'))["rejected"] == 1)
check("cannot release an incomplete check", push(DRV, "gatechecks", dict(half, status="released"))["rejected"] == 1)
noPhoto = all_pass(); noPhoto["ac"] = {"ok": True}
check("cannot release with a photo item missing its photo",
      push(DRV, "gatechecks", dict(half, items=noPhoto, status="released"))["rejected"] == 1)
check("cannot swap the selfie", push(DRV, "gatechecks", dict(half, selfie="u/someone-else.jpg"))["rejected"] == 1)
check("cannot move the start time", push(DRV, "gatechecks", dict(half, startedAt=1))["rejected"] == 1)
check("cannot write a decision", push(DRV, "gatechecks", dict(half, decision={"reason": "ok"}))["rejected"] == 1)
check("cannot delete", push(DRV, "gatechecks", dict(half, _deleted=True))["rejected"] == 1)

fail = all_pass(); fail["ac"] = {"ok": False, "note": "not cooling"}
check("a pass-only release is refused when an item failed",
      push(DRV, "gatechecks", dict(half, items=fail, status="released"))["rejected"] == 1)
check("a failed check goes to the office", push(DRV, "gatechecks", dict(half, items=fail, status="awaiting"))["applied"] == 1)
aw = stored("gc-1")
check("…stamped with when it was sent", isinstance(aw.get("sentAt"), int))
check("the driver cannot release it while it waits",
      push(DRV, "gatechecks", dict(aw, items=all_pass(), status="released"))["rejected"] == 1)

# The office.
check("crew manager cannot decide", push(CREWM, "gatechecks", dict(aw, status="approved", decision={"reason": "x"}))["rejected"] == 1)
check("a decision needs a reason", push(SUPER, "gatechecks", dict(aw, status="held", decision={"reason": " "}))["rejected"] == 1)
check("the office cannot change the items",
      push(SUPER, "gatechecks", dict(aw, items=all_pass(), status="approved", decision={"reason": "fine"}))["rejected"] == 1)
check("supervisor holds the bus", push(SUPER, "gatechecks", dict(aw, status="held", decision={"reason": "fix AC first", "by": "forged"}))["applied"] == 1)
h = stored("gc-1")
check("decision by/at are stamped by the server", h["decision"]["by"] == "u-sup" and h["decision"]["verdict"] == "hold"
      and isinstance(h["decision"]["at"], int))
check("a held check cannot then be approved directly",
      push(OWNER, "gatechecks", dict(h, status="approved", decision={"reason": "go"}))["rejected"] == 1)

# Re-check after a hold.
check("the driver re-opens a held check", push(DRV, "gatechecks", dict(h, status="open"))["applied"] == 1)
o = stored("gc-1")
check("…and the earlier failure stays on record", o.get("failedBefore") == ["ac"])
check("fixed and all passed → released", push(DRV, "gatechecks", dict(o, items=all_pass(), status="released"))["applied"] == 1)
r = stored("gc-1")
check("released is stamped by the server", isinstance(r.get("releasedAt"), int) and r.get("failedBefore") == ["ac"])
push(DRV, "gatechecks", dict(r, releasedAt=1))
check("...and the driver cannot write another time over it", stored("gc-1")["releasedAt"] == r["releasedAt"])
check("a released check is locked", push(DRV, "gatechecks", dict(r, items=fail, status="open"))["rejected"] == 1)
check("…even for the owner", push(OWNER, "gatechecks", dict(r, status="held", decision={"reason": "x"}))["rejected"] == 1)

# Approve path, on a second check.
g2 = dict(base, id="gc-2")
push(DRV, "gatechecks", g2)
push(DRV, "gatechecks", dict(stored("gc-2"), items=fail, status="awaiting"))
check("owner approves a go with a reason",
      push(OWNER, "gatechecks", dict(stored("gc-2"), status="approved", decision={"reason": "AC fixed at Mathura stop"}))["applied"] == 1)
check("approved check records verdict go", stored("gc-2")["decision"]["verdict"] == "go")

# Hold → re-check → go: the hold survives as history.
g4 = dict(base, id="gc-4")
push(DRV, "gatechecks", g4)
push(DRV, "gatechecks", dict(stored("gc-4"), items=fail, status="awaiting"))
push(SUPER, "gatechecks", dict(stored("gc-4"), status="held", decision={"reason": "fix AC"}))
push(DRV, "gatechecks", dict(stored("gc-4"), status="open"))
push(DRV, "gatechecks", dict(stored("gc-4"), status="awaiting"))
check("a re-sent check can be decided again",
      push(OWNER, "gatechecks", dict(stored("gc-4"), status="approved", decision={"reason": "AC fixed, go"}))["applied"] == 1)
g = stored("gc-4")
check("…and the earlier hold is kept as history",
      [d["verdict"] for d in g.get("pastDecisions", [])] == ["hold"] and g["decision"]["verdict"] == "go")
# An answer changed on a held check, in one write: the check opened again with it, as both apps on the phone save it
# (next/screens/tonight.js and v2/screens/gate.js writeItem). The hold stays on it until the office decides again.
g5 = dict(base, id="gc-5")
push(DRV, "gatechecks", g5)
push(DRV, "gatechecks", dict(stored("gc-5"), items=fail, status="awaiting"))
push(SUPER, "gatechecks", dict(stored("gc-5"), status="held", decision={"reason": "fix AC"}))
h5, worn = stored("gc-5"), dict(fail, tyres={"ok": False, "note": "worn"})
check("an answer changed on a held check that still says held is refused",
      push(DRV, "gatechecks", dict(h5, items=worn))["refused"][0]["reason"] == "invalid gate check status" and stored("gc-5") == h5)
check("…and with the check opened again in the same write it is taken, the hold still on it",
      push(DRV, "gatechecks", dict(h5, items=worn, status="open"))["applied"] == 1
      and stored("gc-5")["status"] == "open" and stored("gc-5")["items"]["tyres"]["ok"] is False
      and stored("gc-5")["decision"] == h5["decision"])
check("…then the next sending goes to the office, and is decided on its own",
      push(DRV, "gatechecks", dict(stored("gc-5"), status="awaiting"))["applied"] == 1
      and stored("gc-5")["sentAt"] >= h5["sentAt"] and stored("gc-5")["failedBefore"] == ["ac", "tyres"]
      and push(OWNER, "gatechecks", dict(stored("gc-5"), status="approved", decision={"reason": "tyre changed"}))["applied"] == 1
      and [d["reason"] for d in stored("gc-5")["pastDecisions"]] == ["fix AC"])
check("history cannot be forged by the office", push(OWNER, "gatechecks", dict(g, status="held", pastDecisions=[], decision={"reason": "x"}))["rejected"] == 1)
push(DRV, "gatechecks", dict(g, pastDecisions=[], sentAt=1))
check("...nor by the driver, nor when it went to the office",
      [stored("gc-4").get(k) for k in ("pastDecisions", "sentAt")] == [g["pastDecisions"], g["sentAt"]])

# The office is alerted once, when a check first goes to the office. CHANGED ON PURPOSE (saathi-next-follow-up-ui.md
# section 5): of what, and by whom, who is then not told. What it says and to which phones is test_alerts.py's.
sent = []
S._alert = lambda kind, rec, by=None: sent.append((kind, rec["regNo"], by)) or 1
g3 = dict(base, id="gc-3")
push(DRV, "gatechecks", g3)
push(DRV, "gatechecks", dict(stored("gc-3"), items=fail, status="awaiting"))
check("office is alerted when a bus waits at the gate", sent == [("waiting", "RJ09PA6141", DRV["id"])])
push(DRV, "gatechecks", stored("gc-3"))
check("…and not again on a re-push", len(sent) == 1)

# A check run with no signal, the push of its start lost as well: the server sees it for the first time as sent to the
# office, or as passed (contract 4.4). Refused, "a gate check starts open", so was every Retry of it, and all ten
# answers had to be given again. It is its start and that step, one after the other, and every rule of both holds.
for who, actor in (("the driver", DRV), ("a supervisor", SUPER)):
    def first(rid, **over):
        return push(actor, "gatechecks", dict(base, id="gc-late-" + rid + actor["id"], **over))["applied"] == 1
    t0 = S.now_ms()
    del sent[:]
    check("%s's check that comes for the first time as sent is taken, its time and its sender the server's" % who,
          first("sent", items=fail, status="awaiting", sentAt=5, userId="u-forged"))
    g = stored("gc-late-sent" + actor["id"]) or {}
    check("...and the office is told of it", g.get("status") == "awaiting" and g.get("userId") == actor["id"]
          and g.get("sentAt", 0) >= t0 and "releasedAt" not in g and len(sent) == 1)
    check("...and decides on it", bool(g) and push(OWNER, "gatechecks", dict(g, status="held", decision={"reason": "AC first"}))["applied"] == 1)
    check("one that comes as passed is taken too", first("passed", items=all_pass(), status="released")
          and (stored("gc-late-passed" + actor["id"]) or {}).get("releasedAt", 0) >= t0)
    check("...not one with an item failed, or not answered, or without its photo",
          not first("no1", items=fail, status="released") and not first("no2", items=dict(half["items"]), status="released")
          and not first("no3", items=noPhoto, status="released"))
    check("...nor one with nothing for the office to decide", not first("no4", items=all_pass(), status="awaiting"))
    check("...nor one that says the office has decided",
          not first("no5", items=fail, status="approved") and not first("no6", items=fail, status="held")
          and not first("no7", items=fail, status="awaiting", decision={"reason": "go"}))
    check("...nor one of another bus, or from tomorrow, or with a service that is markup",
          not first("no8", items=fail, status="awaiting", busId="bus-2")
          and not first("no9", items=fail, status="awaiting", startedAt=S.now_ms() + 86400000)
          and not first("no10", items=fail, status="awaiting", serviceId='"><x'))

print("\n%d failed" % len(fails) if fails else "\nall passed")
raise SystemExit(1 if fails else 0)
