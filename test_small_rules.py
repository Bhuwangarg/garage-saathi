#!/usr/bin/env python3
"""The small rules of 22 Dec, as the server keeps them (docs/v2/plan/saathi-next-small-rules-ui.md).

R1   a supplier's bill is marked paid by the owner and the supervisors; the storekeeper enters it, unpaid.
R2   a person changes their own PIN with the one they use now; a wrong one counts as a wrong sign-in.
R4   a bus's own reading is put down by the owner alone, who says which number was wrong.

Drives push() against a throwaway SQLite file and, where a sign-in is part of it, a real server on loopback on a
port the OS picks. PINs are made up for the run and never printed.

    /usr/bin/python3 test_small_rules.py
"""
import contextlib
import io
import json
import os
import sys
import sqlite3
import tempfile
import threading
import time
import urllib.error
import urllib.request

os.environ["DB_PATH"] = tempfile.mktemp(suffix=".db")
os.environ.pop("ENABLE_DEMO_SEED", None)
for _k in ("DATABASE_URL", "TURSO_URL", "TURSO_DATABASE_URL"):
    os.environ.pop(_k, None)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import sync_server as S  # noqa: E402

FAILS = []
OWNER = {"id": "u-own", "role": "owner", "name": "Test Owner"}
SUP = {"id": "u-sup", "role": "supervisor", "name": "Test Supervisor"}
STORE = {"id": "u-st", "role": "store", "name": "Test Store"}
STORE2 = {"id": "u-st2", "role": "store", "name": "Test Store Two"}


def check(label, cond, detail=""):
    print("  %s  %s" % ("ok " if cond else "FAIL", label))
    if not cond:
        if detail != "":
            print("        %s" % (detail,))
        FAILS.append(label)


def stamp():
    """A device's clock at the moment it saves: the server's own, a little later each time."""
    time.sleep(0.003)
    return S.now_ms()


def rec(store, data, upd=None, **beside):
    return dict({"store": store, "id": data["id"], "data": json.loads(json.dumps(data)), "updatedAt": upd or stamp()},
                **json.loads(json.dumps(beside)))


def push(who, *records):
    return S.push(json.loads(json.dumps(records)), who)


def row(store, rid):
    """(data, stamp, rev) as stored, or (None, None, None)."""
    c = S.db()
    try:
        got = c.execute("SELECT data, updatedAt, rev FROM records WHERE store=? AND id=?", (store, rid)).fetchone()
    finally:
        c.close()
    return (json.loads(got[0]), got[1], got[2]) if got else (None, None, None)


def edit(who, store, rid, change, held=None, **beside):
    """`who` changes `change` on the stored copy, or on `held` (data, stamp), and their phone names what it changed."""
    copy, base = (held or row(store, rid))[:2]
    return push(who, rec(store, dict(copy, **change), base=base, touched=sorted(change), **beside))


def landed(r):
    return r["applied"] > 0 and not r["refused"]


def why(r):
    return [x["reason"] for x in r["refused"]]


S.bootstrap()

print("R1. A supplier's bill is marked paid by the owner and the supervisors only")
NOT_YOURS, ENTERED = "only the owner or a supervisor marks a bill as paid", "a bill cannot be changed after it is entered"


def bill(rid, **more):
    return dict({"id": rid, "supplier": "Test Spares", "vendorId": "v-t", "billNo": "T-1", "amount": 1000, "items": "Belt x1",
                 "lines": [], "billPhoto": "", "paymentStatus": "pending", "paidAt": None, "paidBy": None, "at": 1}, **more)


def paid(who):
    return {"paymentStatus": "paid", "paidAt": stamp(), "paidBy": who["id"]}


r = push(STORE, rec("purchases", bill("pu-1")))
check("the storekeeper enters a bill", landed(r) and row("purchases", "pu-1")[0]["paymentStatus"] == "pending", r)
was = row("purchases", "pu-1")
for how, r in (("named", edit(STORE, "purchases", "pu-1", paid(STORE))),
               ("sent whole, as an older phone does", push(STORE, rec("purchases", dict(was[0], **paid(STORE)))))):
    check("the storekeeper marks it paid, %s: refused with that sentence, and nothing moved" % how,
          why(r) == [NOT_YOURS] and row("purchases", "pu-1") == was, r)
r = edit(STORE, "purchases", "pu-1", dict(paid(STORE), amount=1))
check("paid and another amount: told that a bill is not changed", why(r) == [ENTERED] and row("purchases", "pu-1") == was, r)
r = push(STORE, rec("purchases", dict(was[0], _deleted=True)))
check("the storekeeper deletes it: refused as ever", why(r) == ["bills cannot be deleted"], r)
edit(OWNER, "purchases", "pu-1", {"amount": 1100})
r = edit(STORE, "purchases", "pu-1", {}, held=was)
check("a save of theirs that changes nothing, on a copy from before the owner put the amount right: taken, not told off",
      landed(r) and row("purchases", "pu-1")[0]["amount"] == 1100, r)
for who in (SUP, OWNER):
    rid = "pu-" + who["role"]
    push(STORE, rec("purchases", bill(rid)))
    r = edit(who, "purchases", rid, paid(who))
    got = row("purchases", rid)[0]
    check("the %s marks a bill paid: it is, with the day and the name" % who["role"],
          landed(r) and got["paymentStatus"] == "paid" and got["paidBy"] == who["id"] and got["paidAt"], [r, got])
    r = push(STORE, rec("purchases", dict(row("purchases", rid)[0], paymentStatus="pending", paidAt=None, paidBy=None)))
    check("  ...and the storekeeper cannot take that back", why(r) == [NOT_YOURS]
          and row("purchases", rid)[0]["paymentStatus"] == "paid", r)
at = stamp()
first = dict(rec("purchases", bill("pu-2", **paid(STORE)), at), base=0, touched=["paymentStatus"],
             sending={"id": ["pagea", 1], "was": {}, "back": {}, "over": []})
r = push(STORE, first)
got, now_at, _ = row("purchases", "pu-2")
check("a new bill the storekeeper sends as paid is stored, as not paid, with no day and no name",
      landed(r) and (got["paymentStatus"], got["paidAt"], got["paidBy"], got["amount"]) == ("pending", None, None, 1000), [r, got])
check("  ...above the stamp it came with, so that phone hears it", now_at > at and got["updatedAt"] == now_at, [at, now_at])
r = push(STORE, dict(first, sending={"id": ["pagea", 2], "was": {f: ["pagea", 1] for f in first["touched"]}, "back": {}, "over": []}))
check("  ...and sent again because the answer was lost it is taken, and changes nothing",
      r["applied"] == 1 and not r["refused"] and row("purchases", "pu-2")[1] == now_at, r)
r = push(SUP, rec("purchases", bill("pu-3", **paid(SUP))))
check("a new bill a supervisor sends as paid is paid", landed(r) and row("purchases", "pu-3")[0]["paymentStatus"] == "paid", r)

print("\nR4. A bus's own reading is put right by the owner")
OWNERS, MOVED = "only the owner corrects the odometer of a bus", "the reading of this bus changed after it was opened"
WRONG, SVC = 1250000, 1240000


def bus(rid, **more):
    push(OWNER, rec("buses", dict({"id": rid, "regNo": "RJ14 T 1", "company": "Test A", "odometer": WRONG, "odometerAt": 1000,
                                   "lastServiceOdo": SVC, "serviceIntervalKm": 10000}, **more)))
    return row("buses", rid)


def right(was, km, svc=None, svc_was=None):
    """What the owner's sheet writes (plan, section 4)."""
    at = stamp()
    return dict({"odometer": km, "odometerAt": at, "odoFix": {"was": was, "svcWas": svc_was, "at": at}},
                **({} if svc is None else {"lastServiceOdo": svc}))


def reads(rid):
    b = row("buses", rid)[0]
    return b["odometer"], b["lastServiceOdo"]


bus("b-1")
r = edit(OWNER, "buses", "b-1", right(WRONG, 125000, 124000, SVC))
got = row("buses", "b-1")[0]
check("the owner puts 1,250,000 down to 125,000 and the last service with it: stored, with the day and what was wrong",
      landed(r) and reads("b-1") == (125000, 124000) and got["odometerAt"] == got["odoFix"]["at"]
      and got["odoFix"]["was"] == WRONG, [r, got])
was = row("buses", "b-1")
r = edit(SUP, "buses", "b-1", right(125000, 120000))
check("a supervisor sending the same is refused, and nothing moved", why(r) == [OWNERS] and row("buses", "b-1") == was, r)
sent_at = stamp()
r = push(SUP, rec("buses", dict(was[0], odometer=120000, lastServiceOdo=119000, company="Test B"), sent_at, base=was[1],
                  touched=["odometer", "lastServiceOdo", "company"]))
check("a supervisor's lower readings, without it: they go back to the stored ones, and the rest of the save lands",
      landed(r) and reads("b-1") == (125000, 124000) and row("buses", "b-1")[0]["company"] == "Test B", r)
check("  ...above the stamp it came with, so that phone hears it", row("buses", "b-1")[1] > sent_at)
r = edit(SUP, "buses", "b-1", {"odometer": 125500})
check("a higher one lands, as ever", landed(r) and reads("b-1")[0] == 125500, r)

old = bus("b-2")
edit(SUP, "buses", "b-2", {"company": "Test C", "docs": [{"type": "permit", "number": "T-9"}]})
fix = right(WRONG, 125000, 124000, SVC)
r = edit(OWNER, "buses", "b-2", fix, held=old)
got = row("buses", "b-2")[0]
check("on a copy from before somebody else's save: the readings stand as sent, and that save stays",
      landed(r) and reads("b-2") == (125000, 124000) and got["company"] == "Test C" and len(got["docs"]) == 1, [r, got])
edit(SUP, "buses", "b-2", {"odometer": 125300})
was = row("buses", "b-2")
r = edit(OWNER, "buses", "b-2", fix, held=old)
check("sent again after a lost answer, and after the bus has read more: taken, and the newer reading stays",
      r["applied"] == 1 and not r["refused"] and reads("b-2") == (125300, 124000), [r, reads("b-2")])
say = {"id": ["pageb", 1], "was": {}, "back": {}, "over": []}
old = bus("b-3")
r = edit(OWNER, "buses", "b-3", fix, sending=say)
was = row("buses", "b-3")
r2 = edit(OWNER, "buses", "b-3", fix, held=old, sending=dict(say, id=["pageb", 2], was={f: ["pageb", 1] for f in fix}))
check("  ...and where the phone says which sending it is, nothing is left of the second", landed(r) and landed(r2)
      and row("buses", "b-3") == was, [r, r2])

old = bus("b-4")
edit(SUP, "buses", "b-4", {"odometer": 1250300})
was = row("buses", "b-4")
for held, how in ((old, "on the copy from before it"), (was, "on the newest copy, its number the one from before")):
    r = edit(OWNER, "buses", "b-4", right(WRONG, 125000), held=held)
    check("the reading moved while the sheet was open, sent %s: refused, saying so, nothing moved" % how,
          why(r) == [MOVED] and row("buses", "b-4") == was, r)
r = push(OWNER, rec("buses", dict(was[0], odometer=125000, odoFix={"at": 1}), base=was[1], touched=["odometer", "odoFix"]))
check("a correction that does not say what was wrong is refused the same", why(r) == [MOVED], r)

bus("b-5")
before = row("buses", "b-5")[0]                       # as the oldest app still has it
edit(OWNER, "buses", "b-5", right(WRONG, 125000, 124000, SVC))
fixed = row("buses", "b-5")[0]
r = push(SUP, rec("buses", dict(before, company="Test D")))
got = row("buses", "b-5")[0]
check("the oldest app sends the bus whole from before: neither wrong number comes back, and what it changed lands",
      landed(r) and reads("b-5") == (125000, 124000) and got["company"] == "Test D", [r, got])
check("  ...the day of the reading and what was wrong stay with it",
      (got.get("odometerAt"), got.get("odoFix")) == (fixed["odometerAt"], fixed["odoFix"]), got)
r = push(OWNER, rec("buses", dict(before, company="Test E", odometerAt=fixed["odometerAt"] + 60000)))
check("  ...and again after that, from a phone whose clock is a minute ahead: neither the number nor its day",
      landed(r) and reads("b-5") == (125000, 124000) and row("buses", "b-5")[0]["odometerAt"] == fixed["odometerAt"], r)
r = push(SUP, rec("buses", dict(before, odometer=125400, lastServiceOdo=None)))
check("a right, higher reading from it lands", landed(r) and reads("b-5") == (125400, 124000), reads("b-5"))
r = push(SUP, rec("buses", dict(row("buses", "b-5")[0], odoFix={"was": 125400, "svcWas": None, "at": 1})))
check("a whole copy does not say what was wrong: that stays the owner's", landed(r)
      and row("buses", "b-5")[0]["odoFix"] == fixed["odoFix"], [r, row("buses", "b-5")[0]["odoFix"]])
r = edit(SUP, "buses", "b-5", {"odometer": WRONG})
check("somebody who names that very number again is believed: it is a reading", landed(r) and reads("b-5")[0] == WRONG, r)
c = S.db()
line = [json.loads(x[0]) for x in c.execute("SELECT fields FROM changelog WHERE recid='b-1' ORDER BY at, id").fetchall()
        if "odometer" in x[0] and json.loads(x[0]).get("odometer", [None])[0] == WRONG]
c.close()
check("the change log has both numbers of the correction", len(line) == 1 and line[0]["odometer"] == [WRONG, 125000]
      and line[0]["lastServiceOdo"] == [SVC, 124000] and "odoFix" not in line[0], line)

print("\nR2. A person changes their own PIN with the one they use now")
from http.server import ThreadingHTTPServer  # noqa: E402

srv = ThreadingHTTPServer(("127.0.0.1", 0), S.Handler)
threading.Thread(target=srv.serve_forever, daemon=True).start()
BASE = "http://127.0.0.1:%d" % srv.server_address[1]
NOT_RIGHT, SAY_IT, ANOTHER = "the PIN you use now is not right", "type the PIN you use now as well", "choose a different PIN"


def http(path, body=None, token=None):
    head = {"Content-Type": "application/json", **({"Authorization": "Bearer " + token} if token else {})}
    q = urllib.request.Request(BASE + path, json.dumps(body).encode() if body is not None else None, head)
    try:
        with urllib.request.urlopen(q, timeout=20) as a:
            return a.status, json.loads(a.read())
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read())


USED = set()


def new_pin():
    while True:
        p = S.random_pin()
        if p not in USED:
            USED.add(p)
            return p


def person(role):
    pin = new_pin()
    uid = S.create_user("Test %s %d" % (role, len(USED)), role, pin)["id"]
    return uid, pin, sign_in(uid, pin)[1].get("token")


def sign_in(uid, pin):
    return http("/auth/login", {"userId": uid, "pin": pin})


def opens(token):
    return http("/pull?since=999999999", token=token)[0]


said = io.StringIO()
with contextlib.redirect_stdout(said), contextlib.redirect_stderr(said):
    out = []
    for role in ("driver", "store", "owner"):
        uid, pin, tok = person(role)
        two = new_pin()
        out.append((role, uid, pin, tok, two, {
            "none": http("/auth/setpin", {"pin": two}, tok), "none, named": http("/auth/setpin", {"userId": uid, "pin": two}, tok),
            "wrong": http("/auth/setpin", {"old": new_pin(), "pin": two}, tok), "still": (sign_in(uid, two)[0], opens(tok)),
            "right": http("/auth/setpin", {"old": pin, "pin": two}, tok)}))
for role, uid, pin, tok, two, got in out:
    check("%s: without the PIN they use now, their own id named or not: 400, saying so" % role,
          got["none"] == got["none, named"] == (400, {"error": SAY_IT}), [got["none"], got["none, named"]])
    check("%s: with a wrong one: 403, not 401, which would sign the phone out" % role, got["wrong"] == (403, {"error": NOT_RIGHT}), got["wrong"])
    check("  ...the PIN is as it was, and the session goes on", got["still"] == (401, 200), got["still"])
    st, b = got["right"]
    check("%s: with the right one: ok, and a token" % role, st == 200 and b.get("ok") is True and set(b) == {"ok", "token"}, st)
    check("  ...the new token opens /pull, the old one does not", (opens(b.get("token")), opens(tok)) == (200, 401), [opens(b.get("token")), opens(tok)])
    check("  ...the new PIN signs in, the old one does not", (sign_in(uid, two)[0], sign_in(uid, pin)[0]) == (200, 401))
c = S.db()
rows = [json.loads(r[0]) for r in c.execute("SELECT fields FROM changelog WHERE recid=? AND action='edit'", (out[0][1],)).fetchall()]
c.close()
check("the change log says that it changed, once, and not to what", rows == [{"pin": [None, "(changed)"]}], rows)
check("no PIN is in what the server printed", not [p for p in USED if p in said.getvalue()], "one is")

uid, pin, tok = person("driver")
two = new_pin()
for n in range(S.MAX_FAILS + 1):
    r = http("/auth/setpin", {"old": pin, "pin": S.CREW_DEFAULT_PIN}, tok)
check("the old shared PIN as the new one: 400, however often, and never a try", r == (400, {"error": ANOTHER}), r)
got = [http("/auth/setpin", {"old": new_pin(), "pin": two}, tok) for _ in range(S.MAX_FAILS)]
check("%d wrong ones are each answered 403" % S.MAX_FAILS, [g[0] for g in got] == [403] * S.MAX_FAILS, got)
st, b = http("/auth/setpin", {"old": pin, "pin": two}, tok)
check("the next is told to wait, the right PIN or not, and for how long",
      st == 429 and 0 < b.get("retryAfterSec", 0) <= S.LOCK_WINDOW + 1, [st, b])
check("  ...and the sign-in is closed for as long: one count for both", sign_in(uid, pin)[0] == 429)
check("  ...with the PIN as it was and the session open", S.pin_is(uid, pin) and opens(tok) == 200)

uid, pin, tok = person("store")
two = new_pin()
for _ in range(S.MAX_FAILS - 1):
    sign_in(uid, new_pin())
st, b = http("/auth/setpin", {"old": pin, "pin": two}, tok)
check("after four wrong sign-ins the right PIN changes it, and the count starts again",
      st == 200 and [sign_in(uid, new_pin())[0] for _ in range(2)] == [401, 401], st)

uid, pin, tok = person("mechanic")
mine, theirs, real = new_pin(), new_pin(), S.hash_pin


def hash_and_meanwhile(salt, p):
    """Another container changes the PIN after this one has found the old PIN right and before it has written."""
    if p == mine:
        d = sqlite3.connect(os.environ["DB_PATH"])
        d.execute("UPDATE users SET salt='s-other', pin_hash=? WHERE id=?", (real("s-other", theirs), uid))
        d.commit()
        d.close()
    return real(salt, p)


S.hash_pin = hash_and_meanwhile
try:
    r = http("/auth/setpin", {"old": pin, "pin": mine}, tok)
finally:
    S.hash_pin = real
check("two changes at once: the second reads that the PIN is not right, and the first stands",
      r == (403, {"error": NOT_RIGHT}) and S.pin_is(uid, theirs), r)

boss, _pin, tok = person("owner")
uid, pin, theirs = person("driver")
two = new_pin()
r = http("/auth/setpin", {"userId": uid, "pin": two}, tok)
check("a PIN made for somebody else asks for none, and hands nobody a token: as before",
      r == (200, {"ok": True}) and S.pin_is(uid, two) and opens(theirs) == 401, r)
r = http("/auth/setpin", {"userId": boss, "old": two, "pin": new_pin()}, sign_in(uid, two)[1].get("token"))
check("a driver with a PIN in `old` cannot make one for the owner", r[0] == 403 and S.pin_is(boss, _pin), r)
srv.shutdown()

print("\n%s" % ("all passed" if not FAILS else "%d FAILED: %s" % (len(FAILS), "; ".join(FAILS))))
sys.exit(1 if FAILS else 0)
