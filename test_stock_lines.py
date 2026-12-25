#!/usr/bin/env python3
"""A stock line moves the count of its part once, whoever else moved it since and however often it is sent.

A part was sent whole, its count with it, and judged by its stamp: of two storekeepers who each took two off a shelf of
ten, both sending 8, one issue was lost. A phone that says `"lines": 1` beside a part and a stock line has its counts go
by its lines (contract 4.4 `parts`; docs/v2/plan/saathi-next-small-rules-ui.md 6.1). Here the bodies are what the phone
sends, made by hand; test_seam_data_line.js has the real phones. What must hold:

  - the table of 6.1, from a book of 10, and whatever the count is, each phone shows it after its next pull;
  - a line is counted once: sent again, with others, alone, in another order, twice in one push;
  - a delivery's price goes by its line too: once, into the average, and no older copy of the part brings the old one back;
  - a shelf count is a number and a time: what was taken before it is in it, what was taken after it is not;
  - a part the server has not got comes with its lines in it; a deleted one is not moved;
  - every change of a count is in `stockmoves` and in the change log, by whoever sent the line;
  - a phone without the mark is judged as before, beside phones with it.

    python3 test_stock_lines.py
"""
import json
import math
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
OWNER, SUP, ANN, BEN = [{"id": i, "role": r, "name": n} for i, r, n in (
    ("u-own", "owner", "Owner"), ("u-sup", "supervisor", "Sup"), ("u-ann", "store", "Ann"), ("u-ben", "store", "Ben"))]
MIN = 60000
T = S.now_ms() - 120 * MIN                 # minute 0 of every case


def check(label, cond, detail=""):
    print("  %s  %s" % ("ok " if cond else "FAIL", label))
    if not cond:
        if detail != "":
            print("        " + (detail if isinstance(detail, str) else json.dumps(detail, default=str)))
        FAILS.append(label)


def case(name):
    print("\n" + name)


def row(store, rid):
    c = S.db()
    try:
        r = c.execute("SELECT data, updatedAt, rev FROM records WHERE store=? AND id=?", (store, rid)).fetchone()
    finally:
        c.close()
    return (json.loads(r[0]), r[1], r[2]) if r else (None, 0, 0)


def book(pid):
    return (row("parts", pid)[0] or {}).get("qty")


def price(pid):
    return (row("parts", pid)[0] or {}).get("unitCost")


def averaged(have, cost, n, rate):
    """What a part costs after n more of it at `rate`, as both apps work it out (receiveWrites)."""
    return int(math.floor((max(have, 0) * cost + n * rate) / (max(have, 0) + n) + 0.5)) if have + n > 0 else rate


def every(store, pid):
    c = S.db()
    try:
        rows = [json.loads(r[0]) for r in c.execute("SELECT data FROM records WHERE store=? ORDER BY rev", (store,)).fetchall()]
    finally:
        c.close()
    return [r for r in rows if r.get("partId") == pid]


def moves(pid):
    return [(m["was"], m["now"], m["justified"], m["by"]) for m in every("stockmoves", pid)]


def logged(pid):
    """What the change log says of a part's count: who, was, now; oldest first."""
    rows = S.read_changelog(store="parts", rid=pid, limit=500)["rows"]
    return [(r["by"], r["fields"]["qty"][0], r["fields"]["qty"][1]) for r in reversed(rows) if r["action"] == "edit" and "qty" in r["fields"]]


_no = [0]


def new_part(qty=10, **more):
    """A part the server has, counted once upon a time by an old phone."""
    _no[0] += 1
    pid = "p-%d" % _no[0]
    r = S.push([{"store": "parts", "id": pid, "data": dict({"id": pid, "name": "Belt %d" % _no[0], "qty": qty, "unitCost": 100}, **more),
                 "updatedAt": T - 60 * MIN}], SUP)
    assert r["applied"] == 1, r
    return pid


class Phone(object):
    """One phone: its own copy of the parts, what it has still to send, and `lines` on or off."""

    def __init__(self, who, lines=True):
        self.who, self.lines, self.parts, self.owed = who, lines, {}, []

    def pull(self, *pids):
        for pid in pids or list(self.parts):
            d, at, _ = row("parts", pid)
            if d is not None and ("parts", pid) not in [o[:2] for o in self.owed] and at > (self.parts.get(pid) or {}).get("updatedAt", 0):
                self.parts[pid] = d
        return self

    def save(self, store, d, at):
        d = dict(d, updatedAt=max(at, (self.parts.get(d["id"]) or {}).get("updatedAt", 0) + 1) if store == "parts" else at)
        if store == "parts":
            self.parts[d["id"]] = d
        self.owed = [o for o in self.owed if o[:2] != (store, d["id"])] + [(store, d["id"], d)]
        return d

    def line(self, pid, n, minute, **more):
        """A stock line and the count it leaves: n is what comes in, below nothing what goes out. With `rate` it is a line
        of a bill, and the part's price is averaged as the apps do it."""
        at = T + int(minute * MIN)
        if more.get("rate"):
            had = self.parts[pid]
            self.parts[pid] = dict(had, unitCost=averaged(had.get("qty", 0), had.get("unitCost", 0), n, more["rate"]))
        _no[0] += 1
        l = dict({"id": "l-%d" % _no[0], "partId": pid, "type": "in" if n > 0 else "out", "qty": abs(n), "jobId": None,
                  "by": self.who["id"], "at": at}, **more)
        self.save("ledger", l, at)
        self.save("parts", dict(self.parts[pid], qty=self.parts[pid].get("qty", 0) + n), at)
        return l["id"]

    def count(self, pid, n, minute):
        """A shelf count, as counter.js countWrites has it: the audit, and where it found a difference a line, with `counted`
        on it. A phone from before the lines has the line without."""
        had, at = self.parts[pid]["qty"], T + int(minute * MIN)
        _no[0] += 1
        self.save("audits", {"id": "au-%d" % _no[0], "at": at, "by": self.who["id"], "mode": "full", "shrinkValue": 0, "foundValue": 0,
                             "lines": [{"partId": pid, "system": had, "counted": n, "variance": n - had, "value": 0}]}, at)
        return self.line(pid, n - had, minute, **({"counted": n} if self.lines else {})) if n != had else None

    def edit(self, pid, minute, **change):
        self.save("parts", dict(self.parts[pid], **change), T + int(minute * MIN))

    def body(self, only=None):
        out = []
        for store, rid, d in self.owed:
            if only is None or store in only or rid in only:
                r = {"store": store, "id": rid, "data": json.loads(json.dumps(d)), "updatedAt": d["updatedAt"]}
                if self.lines and store in ("parts", "ledger"):
                    r["lines"] = 1
                out.append(r)
        return out

    def send(self, lost=False, only=None, turned=False):
        """Everything it owes, in one push. `lost`: the server has it and the phone never hears so."""
        recs = self.body(only)
        if turned:
            recs.reverse()
        r = S.push(recs, self.who)
        if not lost:
            gone = [(x["store"], x["id"]) for x in recs]
            self.owed = [o for o in self.owed if o[:2] not in gone]
            for s in r.get("same") or []:
                if s["store"] == "parts":
                    self.parts[s["id"]]["updatedAt"] = s["updatedAt"]
        return r


def two(pid, a=ANN, b=BEN):
    return Phone(a).pull(pid), Phone(b).pull(pid)


def shows(pid, n, *phones):
    """The book says n, and so does each phone after its next pull."""
    for p in phones:
        p.pull(pid)
    got = [p.parts[pid].get("qty") for p in phones]
    check("the book says %s, and so does every phone after its next pull" % n, book(pid) == n and all(q == n for q in got), {"book": book(pid), "phones": got})


def costs(pid, n, *phones):
    """The book has this price of the part, and so has each phone after its next pull."""
    for x in phones:
        x.pull(pid)
    got = [x.parts[pid].get("unitCost") for x in phones]
    check("the price is %s, there and on every phone after its next pull" % n, price(pid) == n and all(q == n for q in got), {"book": price(pid), "phones": got})


def clean(*answers):
    check("nothing is refused", all(not r["refused"] and not r["rejected"] for r in answers), answers)


# ---------------------------------------------------------------- the table of 6.1
case("Two phones each take 2, both send 8")
p = new_part()
a, b = two(p)
a.line(p, -2, 1)
b.line(p, -2, 2)
r1, r2 = a.send(), b.send()
clean(r1, r2)
check("neither is told that the part stands under the stamp it had", "same" not in r1 and "same" not in r2, [r1, r2])
shows(p, 6, a, b)
check("each issue is a count move that its line explains", moves(p) == [(10, 8, True, "u-ann"), (8, 6, True, "u-ben")], moves(p))
check("and a line of the change log, in the name of who took it", logged(p) == [("u-ann", 10, 8), ("u-ben", 8, 6)], logged(p))

case("...and the later one first")
p = new_part()
a, b = two(p)
a.line(p, -2, 1)
b.line(p, -2, 2)
clean(b.send(), a.send())
shows(p, 6, a, b)

case("The same request twice")
p = new_part()
a, b = two(p)
a.line(p, -2, 1)
r1 = a.send(lost=True)
was = row("parts", p)
r2 = a.send()
clean(r1, r2)
check("all of it is taken the second time as well, and the part stands as it stood", r2["applied"] == 2 and row("parts", p) == was, [r2, was, row("parts", p)])
shows(p, 8, a, b)
check("one count move, one line in the change log", len(moves(p)) == 1 and len(logged(p)) == 1, [moves(p), logged(p)])

case("2 taken, the answer lost, 3 more taken, all sent again")
p = new_part()
a, b = two(p)
a.line(p, -2, 1)
r1 = a.send(lost=True)
a.line(p, -3, 2)
clean(r1, a.send())
shows(p, 5, a, b)
check("two count moves, both explained", moves(p) == [(10, 8, True, "u-ann"), (8, 5, True, "u-ann")], moves(p))

case("2 taken before a count of 9, arriving after it")
p = new_part()
a, b = two(p)
a.line(p, -2, 1)
b.count(p, 9, 5)
clean(b.send(), a.send())
shows(p, 9, a, b)
check("the count is the only move, and it is explained", moves(p) == [(10, 9, True, "u-ben")], moves(p))

case("2 taken after a count of 9, arriving before it")
p = new_part()
a, b = two(p)
b.count(p, 9, 5)
a.line(p, -2, 6)
clean(a.send(), b.send())
shows(p, 7, a, b)
check("both moves are explained, the count's too", moves(p) == [(10, 8, True, "u-ann"), (8, 7, True, "u-ben")], moves(p))

case("...on a phone four minutes slow, a minute after it, and on one four minutes fast, a minute before it")
for off, minute, left in ((-4, 6, 7), (4, 4, 9)):       # a line's own `at` is the phone's clock as it stands; its stamp is not
    p = new_part()
    a, b = two(p)
    a.count(p, 9, 5)
    b.line(p, -2, minute, at=T + (minute + off) * MIN)
    clean(a.send(), b.send())
    shows(p, left, a, b)
    p = new_part()
    a, old, b = Phone(ANN).pull(p), Phone(BEN, lines=False).pull(p), Phone(SUP).pull(p)
    old.count(p, 9, 5)
    b.line(p, -2, minute, at=T + (minute + off) * MIN)
    clean(old.send(), b.send())
    shows(p, left, a, b)

case("...with it, in either order of the push")
for turned in (False, True):
    p = new_part()
    a, b = two(p)
    b.count(p, 9, 5)
    b.line(p, -2, 6)
    clean(b.send(turned=turned))
    shows(p, 7, a, b)

case("...and after it")
p = new_part()
a, b = two(p)
b.count(p, 9, 5)
a.line(p, -2, 6)
clean(b.send(), a.send())
shows(p, 7, a, b)

case("A lost answer, a colleague's change, sent again (R6d)")
p = new_part()
a, b = two(p)
a.line(p, -2, 1)
r1 = a.send(lost=True)
b.pull(p)
b.line(p, -1, 2)
b.edit(p, 121, name="V-belt")
r2, r3 = b.send(), a.send()
clean(r1, r2, r3)
shows(p, 7, a, b)
check("the colleague's name for it stands, on both phones", all(x.parts[p]["name"] == "V-belt" for x in (a, b)) and row("parts", p)[0]["name"] == "V-belt", row("parts", p))

case("...the colleague's change made before the phone's line, so that the part is the older one and its line is new")
p = new_part()
a, b = two(p)
a.line(p, -2, 1)
b.edit(p, 5, name="V-belt")
clean(b.send(), a.send())
shows(p, 8, a, b)
check("the name stands", row("parts", p)[0]["name"] == "V-belt", row("parts", p))

case("Two tabs of one phone: the part goes with one line, the other line goes alone")
p = new_part()
a, b = two(p)
one = a.line(p, -2, 1)
other = a.line(p, -3, 2)
r1 = a.send(only=[p, one])
check("the first line alone is counted", book(p) == 8, book(p))
clean(r1, a.send(only=[other]))
shows(p, 5, a, b)
check("the part that did not come is logged too, by who sent its line", logged(p) == [("u-ann", 10, 8), ("u-ann", 8, 5)] and row("parts", p)[0]["_by"] == "u-ann", logged(p))

case("An older phone sends its whole part")
p = new_part()
new, old = Phone(ANN).pull(p), Phone(BEN, lines=False).pull(p)
new.line(p, -2, 1)
old.line(p, -3, 0.5)
new.send()
r = old.send()
check("its count from before the other's issue is refused as stale, as today", [(x["store"], x["reason"]) for x in r["refused"]] == [("parts", "stale")] and book(p) == 8, r)
p = new_part()
new, old = Phone(ANN).pull(p), Phone(BEN, lines=False).pull(p)
new.line(p, -2, 1)
clean(new.send())
old.pull(p)
old.line(p, -3, 121)
clean(old.send())
check("one on the latest copy is taken whole", book(p) == 5 and moves(p)[-1] == (8, 5, True, "u-ben"), [book(p), moves(p)])
new.pull(p)
new.line(p, -1, 122)
clean(new.send())
shows(p, 4, new, old)

# ---------------------------------------------------------------- what the table leaves out
case("Half a request is stored, and the rest is sent again")
for first in ("part", "line"):
    p = new_part()
    a, b = two(p)
    l = a.line(p, -2, 1)
    r1 = a.send(only=[p] if first == "part" else [l], lost=True)
    half = book(p)
    clean(r1, a.send())
    check("the %s went first: the line is what moved the count" % first, half == (10 if first == "part" else 8), half)
    shows(p, 8, a, b)

case("Two lines of one part in one push, and one of another part")
p, q = new_part(), new_part(4)
a, b = two(p)
a.pull(q), b.pull(q)
a.line(p, -2, 1)
a.line(p, 5, 2)
a.line(q, -1, 3)
clean(a.send())
shows(p, 13, a, b)
shows(q, 3, a, b)
check("one count move for each part", moves(p) == [(10, 13, True, "u-ann")] and moves(q) == [(4, 3, True, "u-ann")], [moves(p), moves(q)])

case("One stock line twice in one push")
p = new_part()
a, b = two(p)
a.line(p, -2, 1)
S.push(a.body() + a.body(), ANN)
a.owed = []
shows(p, 8, a, b)

case("Lines that come to nothing leave the part as it was")
p = new_part()
a, b = two(p)
a.line(p, -2, 1)
a.line(p, 2, 2)
clean(a.send())
shows(p, 10, a, b)
check("no count move and no line in the change log", moves(p) == [] and logged(p) == [], [moves(p), logged(p)])

case("A stock line changed after it was stored")
p = new_part()
a, b = two(p)
l = a.line(p, -2, 1)
a.send()
d = dict(row("ledger", l)[0], qty=7)
r = S.push([{"store": "ledger", "id": l, "data": d, "updatedAt": S.now_ms(), "lines": 1}], ANN)
check("it is refused, and the count stays", [x["reason"] for x in r["refused"]] == ["ledger is append-only"] and book(p) == 8, [r, book(p)])

case("A line without a time, a number above 0, a direction or a part")
p = new_part()
at = T + MIN
for i, bad in enumerate([{"at": None}, {"at": 0}, {"at": "soon"}, {"at": True}, {"qty": 0}, {"qty": -2}, {"qty": None}, {"qty": "two"}, {"qty": True}, {"qty": [2]},
                         {"qty": 10 ** 400}, {"type": "sideways"}, {"partId": None}, {"partId": ["p"]}, {"partId": "p-nowhere"}]):
    d = dict({"id": "l-bad-%d" % i, "partId": p, "type": "out", "qty": 2, "at": at}, **bad)
    r = S.push([{"store": "ledger", "id": d["id"], "data": d, "updatedAt": at, "lines": 1}], ANN)
    check("%s: stored, and moves nothing" % list(bad.items())[0][0] + " " + str(list(bad.values())[0])[:12], r["applied"] == 1 and book(p) == 10, [r, book(p)])
r = S.push([{"store": "ledger", "id": "l-bad-c", "data": {"id": "l-bad-c", "partId": p, "type": "out", "qty": 2, "at": at, "counted": "nine"}, "updatedAt": at, "lines": 1}], ANN)
check("a `counted` that is no number: an ordinary line", book(p) == 8, book(p))

case("Quarters and tenths")
p = new_part(10)
a, b = two(p)
for i in range(3):
    a.line(p, -0.1, i + 1)
clean(a.send())
check("ten less three tenths is 9.7", book(p) == 9.7, book(p))
p = new_part(0.3)
a = Phone(ANN).pull(p)
a.line(p, -0.1, 1)
a.send()
check("three tenths less one is two", book(p) == 0.2, book(p))
p = new_part(10)
a = Phone(ANN).pull(p)
a.line(p, -2, 1)
a.send()
check("a whole number stays one", json.dumps(book(p)) == "8", json.dumps(book(p)))

case("A part nobody has counted")
p = new_part(None)
a, b = two(p)
a.parts[p].pop("qty")
a.line(p, -2, 1)
clean(a.send())
shows(p, -2, a, b)

case("A count sent without a line is not read")
p = new_part()
a, b = two(p)
a.edit(p, 121, qty=3, name="V-belt")
clean(a.send())
shows(p, 10, a, b)
check("the name is", b.parts[p]["name"] == "V-belt", b.parts[p])

case("A name or a price alone, older than the record")
p = new_part()
a, b = two(p)
a.edit(p, 1, name="Old belt")
b.edit(p, 2, name="V-belt")
b.send()
r = a.send()
check("is stale, as today", [x["reason"] for x in r["refused"]] == ["stale"] and row("parts", p)[0]["name"] == "V-belt", r)

case("...and one with the very stamp of the record: two phones a moment behind the server each saved just after its copy")
p = new_part()
a, b = two(p)
b.line(p, -2, 5)
a.edit(p, 5, name="V-belt")
b.send()
r = a.send()
check("is stale", [x["reason"] for x in r["refused"]] == ["stale"], r)
shows(p, 8, a, b)

# ---------------------------------------------------------------- shelf counts
case("Two counts of one shelf, in either order")
for first in (0, 1):
    p = new_part()
    a, b = two(p)
    a.count(p, 9, 5)
    b.count(p, 4, 10)
    pair = [a, b] if first == 0 else [b, a]
    clean(pair[0].send(), pair[1].send())
    shows(p, 4, a, b)
    check("the count's time is kept on the part", row("parts", p)[0].get("countedAt") == T + 10 * MIN, row("parts", p))

case("A count sent twice, somebody's issue in between")
p = new_part()
a, b = two(p)
a.count(p, 7, 5)
r1 = a.send(lost=True)
b.pull(p)
b.line(p, -1, 6)
clean(r1, b.send(), a.send())
shows(p, 6, a, b)

case("A count, and lines of an older phone after it")
p = new_part()
a, old = Phone(ANN).pull(p), Phone(BEN, lines=False).pull(p)
a.count(p, 9, 5)
old.line(p, -2, 6)
clean(old.send(), a.send())
shows(p, 7, a, old)

case("A count of an older phone, and what was taken before it on a phone that had no signal")
for how in ("in one push", "its audit first", "its audit last"):
    p = new_part()
    a, old = Phone(ANN).pull(p), Phone(BEN, lines=False).pull(p)
    a.line(p, -2, 1)
    old.count(p, 9, 5)
    if how != "in one push":
        clean(old.send(only=["audits"] if how == "its audit first" else ["parts", "ledger"]))
    clean(old.send())
    clean(a.send())
    check(how + ": it is in the count already", book(p) == 9, book(p))
    a.line(p, -3, 6)
    clean(a.send())
    shows(p, 6, a, old)
    check("...and nothing about that stands on the part", "countedAt" not in row("parts", p)[0], row("parts", p))

case("...and a count from before it, on that phone")
p = new_part()
a, old = Phone(ANN).pull(p), Phone(BEN, lines=False).pull(p)
a.count(p, 4, 1)
old.count(p, 9, 5)
clean(old.send(), a.send())
shows(p, 9, a, old)

case("...one that is not taken, a colleague having changed the part since: what was taken before it is still to be counted")
for how in ("in one push", "its part first", "its answer lost, and sent again"):
    p = new_part()
    a, old, sup = Phone(ANN).pull(p), Phone(BEN, lines=False).pull(p), Phone(SUP).pull(p)
    a.line(p, -2, 1)
    old.count(p, 8, 5)
    sup.line(p, -1, 10)
    clean(sup.send())
    if how == "its answer lost, and sent again":
        old.send(lost=True)
    r = old.send(turned=how == "its part first")
    check(how + ": its part is refused, its record of the count is kept", [(x["store"], x["reason"]) for x in r["refused"]] == [("parts", "stale")]
          and r["applied"] == 2, r)
    clean(a.send())
    shows(p, 7, a, old, sup)
    check("...and the change log has the count as it was sent", all("untaken" not in x["fields"] for x in S.read_changelog(store="audits", limit=500)["rows"]))

case("...one saved with an issue before the update, both sent after it: the number counted stands in its record, not on its line")
p = new_part()
a, b = two(p)
a.lines = False
a.line(p, -2, 1)
a.count(p, 7, 5)
a.lines = True
b.line(p, -1, 10)
clean(b.send(), a.send())
shows(p, 6, a, b)

case("...and what a colleague had taken before it, which that phone had not heard of: it is in the number, and comes off once")
for how in ("the issue first", "the count first"):
    p = new_part()
    a, b = two(p)
    b.line(p, -2, 1)
    a.lines = False
    a.count(p, 8, 5)
    a.lines = True
    clean(*[x.send() for x in ((b, a) if how == "the issue first" else (a, b))])
    a.line(p, -3, 6)
    clean(a.send())
    shows(p, 5, a, b)

case("...its record sent ahead of it: what the same person took before the count is still to come, and comes off")
p = new_part()
a, b = two(p)
a.lines = False
a.line(p, -2, 1)
a.count(p, 7, 5)
a.lines = True
b.edit(p, 10, name="V-belt")
clean(b.send(), a.send(only=["audits"]), a.send())
shows(p, 7, a, b)

case("...one that found the shelf as the book has it says nothing, as ever")
p = new_part()
a, old = Phone(ANN).pull(p), Phone(BEN, lines=False).pull(p)
a.line(p, -2, 1)
old.count(p, 10, 5)
old.edit(p, 6, name="V-belt")
clean(old.send(), a.send())
shows(p, 8, a, old)

case("The time of a count holds over every write")
p = new_part()
a, b = two(p)
a.count(p, 9, 5)
a.send()
old = Phone(SUP, lines=False).pull(p)
old.parts[p].pop("countedAt", None)
old.edit(p, 121, name="V-belt")
clean(old.send())
b.line(p, -2, 1)
clean(b.send())
shows(p, 9, a, b)
b.edit(p, 122, name="Belt again", countedAt=1)
clean(b.send())
check("and no phone writes it", row("parts", p)[0].get("countedAt") == T + 5 * MIN, row("parts", p))

case("A shelf count saved before the update and sent after it: no `counted`, so its line moves the count by the difference")
p = new_part()
a, b = two(p)
a.line(p, -1, 5)
b.line(p, -2, 1)
clean(a.send(), b.send())
shows(p, 7, a, b)

case("A PC with a flat battery: its lines say 2010, its records are stamped by the server's clock")
p = new_part()
a, b = two(p)
a.count(p, 9, 5)
a.send()
b.line(p, -2, 6, at=1262304000000)
clean(b.send())
shows(p, 7, a, b)
p = new_part()
a, b = two(p)
a.line(p, -1, 5, at=T + 5 * 365 * 24 * 60 * MIN, counted=9)
a.send()
b.line(p, -2, 6)
clean(b.send())
shows(p, 7, a, b)

# ---------------------------------------------------------------- parts that are new, deleted, or somebody else's
case("A part made on this phone comes with its stock in it")
_no[0] += 1
p = "p-new-%d" % _no[0]
a, b = Phone(ANN), Phone(BEN)
a.save("parts", {"id": p, "name": "New belt", "qty": 0, "unitCost": 50}, T + MIN)
a.line(p, 10, 1)
r1 = a.send(lost=True)
clean(r1, a.send())
b.pull(p)
shows(p, 10, a, b)
check("no count move: it had no count to change", moves(p) == [], moves(p))
a.line(p, -2, 121)
clean(a.send())
shows(p, 8, a, b)

case("...and a line of the same phone that was in that count is not counted again when it comes alone")
for ahead in (0, 40):                      # its clock is that many seconds ahead; both apps stamp the lines no later than the part
    _no[0] += 1
    p = "p-new-%d" % _no[0]
    a, b = Phone(ANN), Phone(BEN)
    a.save("parts", {"id": p, "name": "New belt", "qty": 0, "unitCost": 0}, T + MIN)
    a.line(p, 10, 1, rate=50, at=T + MIN + ahead * 1000)
    clean(a.send(only=[p]), a.send())
    b.pull(p)
    shows(p, 10, a, b)
    costs(p, 50, a, b)
    b.line(p, -4, 3)
    a.line(p, -1, 4)
    clean(b.send(), a.send())
    shows(p, 5, a, b)

case("...a second delivery of it within the minute is one more, on a phone whose clock is half a minute behind too")
_no[0] += 1
p = "p-new-%d" % _no[0]
a, b = Phone(ANN), Phone(BEN)
a.save("parts", {"id": p, "name": "New belt", "qty": 0, "unitCost": 0}, T + MIN)
a.line(p, 10, 1, rate=50, at=T + MIN / 2)
clean(a.send())
a.line(p, 5, 1.3, rate=80, at=T + int(0.8 * MIN))
clean(a.send())
b.pull(p)
shows(p, 15, a, b)
costs(p, 60, a, b)

case("...and a count of it is one")
_no[0] += 1
p = "p-new-%d" % _no[0]
a = Phone(ANN)
a.save("parts", {"id": p, "name": "New belt", "qty": 5}, T + MIN)
a.count(p, 9, 5)
clean(a.send())
b = Phone(BEN).pull(p)
b.line(p, -2, 1)
clean(b.send())
shows(p, 9, a, b)

case("A deleted part is not moved, and its lines are kept")
p = new_part()
a, b = two(p)
gone = Phone(OWNER).pull(p)
gone.edit(p, 5, _deleted=True)
gone.send()
l = a.line(p, -2, 1)
r = a.send()
check("the part is not brought back, which is said, and stays deleted with its count", [x["reason"] for x in r["refused"]] == [S.PART_GONE] and row("parts", p)[0].get("_deleted") and book(p) == 10
      and row("ledger", l)[0] is not None, [r, row("parts", p)])

case("A part deleted on a phone that had issued from it, a colleague having changed it since")
p = new_part()
a, b = two(p)
a.line(p, -2, 1)
a.edit(p, 2, _deleted=True)
b.edit(p, 5, name="V-belt")
b.send()
r = a.send()
check("the delete is told, the issue is counted", [(x["store"], x["reason"]) for x in r["refused"]] == [("parts", "stale")] and book(p) == 8 and not row("parts", p)[0].get("_deleted"), [r, row("parts", p)])

case("The minimum of a part, saved alone on an old copy, with another tab's line")
p = new_part(reorderLevel=2)
a, b = two(p)
b.line(p, -3, 1)
b.send()
a.edit(p, 2, reorderLevel=6, levelAt=T + 2 * MIN)
clean(a.send())
check("the minimum is taken", row("parts", p)[0].get("reorderLevel") == 6, row("parts", p))
shows(p, 7, a, b)
p = new_part(reorderLevel=2)
a, b = two(p)
a.line(p, -3, 1)
b.edit(p, 2, reorderLevel=6, levelAt=T + 2 * MIN)
clean(b.send(), a.send())
shows(p, 7, a, b)
check("...and one set by somebody else since stands", b.parts[p]["reorderLevel"] == 6, b.parts[p])

case("...and one set on the phone whose part is the older one, with an issue of its own")
p = new_part(reorderLevel=2)
a, b = two(p)
a.edit(p, 1, reorderLevel=6, levelAt=T + MIN)
a.line(p, -3, 2)
b.line(p, -1, 5)
clean(b.send(), a.send())
shows(p, 6, a, b)
check("is taken: nobody has set another since", [x.parts[p]["reorderLevel"] for x in (a, b)] == [6, 6] and row("parts", p)[0]["levelAt"] == T + MIN, row("parts", p))
check("...and stands in the change log, under who set it", [r["by"] for r in S.read_changelog(store="parts", rid=p)["rows"] if r["action"] == "edit" and "reorderLevel" in r["fields"]] == ["u-ann"], S.read_changelog(store="parts", rid=p)["rows"])
p = new_part(reorderLevel=2)
a, b = two(p)
a.edit(p, 1, reorderLevel=6, levelAt=T + MIN)
a.line(p, 2, 2)
a.line(p, -2, 3)
b.edit(p, 5, name="V-belt")
clean(b.send(), a.send())
shows(p, 10, a, b)
check("...where its own lines come to nothing as well", b.parts[p]["reorderLevel"] == 6 and b.parts[p]["name"] == "V-belt", b.parts[p])

case("A whole count of an older phone from before the lines, on a part whose minimum was set in between")
p = new_part(reorderLevel=2)
a, b = two(p)
old = Phone(SUP, lines=False).pull(p)
old.edit(p, 1, qty=3)
a.edit(p, 2, reorderLevel=6, levelAt=T + 2 * MIN)
a.send()
b.line(p, -2, 3)
b.send()
r = old.send()
check("is stale: the lines have moved the count since", [x["reason"] for x in r["refused"]] == ["stale"] and book(p) == 8 and "wholeAt" not in row("parts", p)[0], [r, row("parts", p)])

case("A bill in Stock arrived, prices and all")
p, q = new_part(), new_part(2)
a, b = two(p)
a.pull(q), b.pull(q)
b.line(p, -4, 1)
a.save("purchases", {"id": "pur-1", "supplier": "Test Supplier", "amount": 900, "lines": [{"partId": p, "qty": 5, "cost": 130}, {"partId": q, "qty": 3, "cost": 80}],
                     "paymentStatus": "pending", "at": T + 2 * MIN}, T + 2 * MIN)
a.line(p, 5, 2, rate=130)
a.line(q, 3, 2, rate=80)
check("the phone has it averaged over the ten it knows of", a.parts[p]["unitCost"] == 110, a.parts[p])
clean(b.send(), a.send())
shows(p, 11, a, b)
shows(q, 5, a, b)
costs(p, 114, a, b)                        # six were left at 100, and five came at 130
costs(q, 88, a, b)
check("the count moves are explained, and the log has count and price in one line", moves(p) == [(10, 6, True, "u-ben"), (6, 11, True, "u-ann")]
      and moves(q) == [(2, 5, True, "u-ann")] and logged(p) == [("u-ben", 10, 6), ("u-ann", 6, 11)] and len(S.read_changelog(store="parts", rid=q)["rows"]) == 2,
      [moves(p), moves(q), logged(p)])
old = Phone(SUP, lines=False)
old.parts[p] = dict(row("parts", p)[0], qty=2)
old.save("parts", old.parts[p], 0)
old.owed = [(s, i, dict(d, updatedAt=T + 3 * MIN)) for s, i, d in old.owed]
r = old.send()
check("a whole count of an older phone from before it came is stale", [x["reason"] for x in r["refused"]] == ["stale"] and book(p) == 11, [r, book(p)])

case("A delivery booked with no signal, somebody having set the part's minimum since")
p = new_part(reorderLevel=2)
a, b = two(p)
a.line(p, 5, 2, rate=130)
b.edit(p, 3, reorderLevel=6, levelAt=T + 3 * MIN)
clean(b.send(), a.send())
shows(p, 15, a, b)
costs(p, 110, a, b)
check("...and the minimum stands", row("parts", p)[0]["reorderLevel"] == 6, row("parts", p))

case("A delivery booked with no signal, a colleague having issued since: the part is the older one, and its price is not lost")
p = new_part()
a, b = two(p)
a.line(p, 5, 2, rate=130)
b.line(p, -4, 5)
r1 = b.send()
r2 = a.send(lost=True)
clean(r1, r2, a.send())
shows(p, 11, a, b)
costs(p, 114, a, b)
check("once, though it was sent twice, and the log has count and price in one line", len(S.read_changelog(store="parts", rid=p)["rows"]) == 3, S.read_changelog(store="parts", rid=p)["rows"])

case("Two deliveries at two prices, on two phones that had not heard of each other")
p = new_part()
a, b = two(p)
a.line(p, 5, 1, rate=130)
b.line(p, 5, 2, rate=160)
clean(a.send(), b.send())
shows(p, 20, a, b)
costs(p, 123, a, b)                        # (10 at 100, 5 at 130) = 110; (15 at 110, 5 at 160) = 122.5

case("An issue on a copy from before a delivery, saved after it, does not bring the old price back")
p = new_part()
a, b = two(p)
a.line(p, 5, 1, rate=130)
b.line(p, -1, 5)
clean(a.send(), b.send())
shows(p, 14, a, b)
costs(p, 110, a, b)

case("Two lines of one part on one bill, one line with no price, and stock that was below nothing")
p, q = new_part(), new_part(-3)
a, b = two(p)
a.pull(q), b.pull(q)
for n, rate in ((5, 130), (5, 160), (2, 0)):
    a.line(p, n, 1, rate=rate)
a.line(q, 2, 1, rate=140)
a.line(q, 4, 1, rate=90.5)
mine = [a.parts[x]["unitCost"] for x in (p, q)]
clean(a.send())
shows(p, 22, a, b)
costs(p, mine[0], a, b)
shows(q, 3, a, b)
costs(q, mine[1], a, b)

case("A delivery older than a shelf count: the shelf has it already, its price is new")
p = new_part()
a, b = two(p)
a.line(p, 5, 1, rate=130)
b.count(p, 15, 5)
clean(b.send(), a.send())
shows(p, 15, a, b)
costs(p, 110, a, b)

case("A price that is no price")
for i, bad in enumerate(["ten", None, -5, 0, True, [130], 10 ** 400]):
    p = new_part()
    at = T + MIN
    d = {"id": "l-rate-%d" % i, "partId": p, "type": "in", "qty": 2, "at": at, "rate": bad}
    r = S.push([{"store": "ledger", "id": d["id"], "data": d, "updatedAt": at, "lines": 1}], ANN)
    check("%s: counted, and the part costs what it did" % str(bad)[:8], r["applied"] == 1 and (book(p), price(p)) == (12, 100), [r, row("parts", p)])

case("A delivery saved before the update and sent after it: its line does not say what it cost, so the part does, as it did")
p = new_part()
a, b = two(p)
a.parts[p] = dict(a.parts[p], unitCost=110)
a.line(p, 5, 1)
clean(a.send())
shows(p, 15, a, b)
costs(p, 110, a, b)

case("A part stored again only so that a phone hears its count: an older phone's count is judged as if it had not been")
p = new_part()
a, old = Phone(ANN).pull(p), Phone(BEN, lines=False).pull(p)
a.edit(p, 1, qty=3)
a.send()
check("the phone takes the count that stands", row("parts", p)[1] > T + 100 * MIN and book(p) == 10, row("parts", p))
old.edit(p, 2, qty=4)
clean(old.send())
check("and the older phone's is taken", book(p) == 4, book(p))

case("A deleted job card's parts go back on the shelf, sent twice")
p = new_part()
a, b = two(p)
a.line(p, -3, 1)
a.send()
b.line(p, -1, 2)
b.send()
o = Phone(OWNER).pull(p)
o.line(p, 3, 3, reason="Back from a deleted job card")
r1 = o.send(lost=True)
clean(r1, o.send())
shows(p, 9, a, b, o)
check("all of it explained", all(m[2] for m in moves(p)) and len(moves(p)) == 3, moves(p))

case("Whole days drawn from fixed seeds: three phones, two parts, issues, deliveries, counts, names, prices and minimums, answers lost, tabs, late signal")
bad = []
for seed in range(150):
    rnd = random.Random(seed)
    ps = [new_part(), new_part(3)]
    team = [Phone(w).pull(*ps) for w in (ANN, BEN, SUP)]
    said = {p: [] for p in ps}                          # every line there is: when, what it adds, the count it stands for
    refused, came = [], set()
    worth = {ps[0]: [10, 100], ps[1]: [3, 100]}         # the count and the price by the lines alone, in the order they came in

    def goes(ph, lost=False, only=None, turned=False):
        """ph sends, and what is new of it goes on `worth`."""
        for r in (ph.body(only)[::-1] if turned else ph.body(only)):
            d = r["data"]
            if r["store"] == "ledger" and r["id"] not in came:
                came.add(r["id"])
                w, n = worth[d["partId"]], d["qty"] if d["type"] == "in" else -d["qty"]
                if d.get("rate"):
                    w[1] = averaged(w[0], w[1], n, d["rate"])
                w[0] += n
        return ph.send(lost=lost, only=only, turned=turned)["refused"]

    for minute in range(1, 41):
        ph, p = rnd.choice(team), rnd.choice(ps)
        do = rnd.random()
        if do < 0.35:
            n = rnd.choice([-3, -2, -1, 4])
            ph.line(p, n, minute)
            said[p].append((minute, n, None))
        elif do < 0.45:
            n = rnd.randrange(0, 12)
            if ph.count(p, n, minute):
                said[p].append((minute, 0, n))
        elif do < 0.5:
            ph.edit(p, minute, reorderLevel=rnd.randrange(9), levelAt=ph.parts[p].get("updatedAt", 0) and max(T + minute * MIN, ph.parts[p]["updatedAt"] + 1))
        elif do < 0.55:
            ph.line(p, 3, minute, rate=rnd.randrange(50, 200))
            said[p].append((minute, 3, None))
        elif do < 0.9 and ph.owed:
            only = None if rnd.random() < 0.7 else rnd.sample([o[1] for o in ph.owed], rnd.randrange(1, len(ph.owed) + 1))
            refused += goes(ph, lost=rnd.random() < 0.4, only=only, turned=rnd.random() < 0.3)
        else:
            ph.pull()
    for ph in team:
        refused += goes(ph)
    for ph in team:
        ph.pull()
    for p, start in zip(ps, (10, 3)):
        last = max([x for x in said[p] if x[2] is not None] or [(0, 0, start)])
        want = last[2] + sum(x[1] for x in said[p] if x[0] > last[0])
        chain, log = [(start, start)] + [m[:2] for m in moves(p)], [(start, start)] + [m[1:] for m in logged(p)]
        whole = all(m[2] for m in moves(p)) and all(y[0] == x[1] for c in (chain, log) for x, y in zip(c, c[1:])) and chain[-1][1] == log[-1][1] == want
        # One price, there and on every phone: each delivery's once, over what was there when it came in. A shelf count
        # changes what was there, so a part that was counted is only held to lie between the prices there were.
        rates = [100] + [l["rate"] for l in every("ledger", p) if l.get("rate")]
        fair = {ph.parts[p]["unitCost"] for ph in team} == {price(p)} and min(rates) <= price(p) <= max(rates) \
            and (last != (0, 0, start) or price(p) == worth[p][1])
        if (book(p) != want or [ph.parts[p]["qty"] for ph in team] != [want] * 3 or not whole or not fair
                or any(x["reason"] != "stale" or x["store"] != "parts" for x in refused)):
            bad.append((seed, p, want, book(p), [ph.parts[p]["qty"] for ph in team], chain, log, price(p), rates))
check("every count is the last shelf count and what came and went since; every phone has it; `stockmoves` and the log tell it without a gap; one price", not bad, "%d: %r" % (len(bad), bad[:2]))

case("A push of an older build, with no mark at all, is answered field for field as before")
p = new_part()
old = Phone(ANN, lines=False).pull(p)
old.line(p, -2, 1)
r = old.send()
d = row("parts", p)[0]
check("taken, one explained move, and nothing of the new fields on it", r["applied"] == 2 and moves(p) == [(10, 8, True, "u-ann")] and "countedAt" not in d and "madeAt" not in d and d["updatedAt"] == T + MIN, [r, d])

print("\nRESULT: " + ("ALL PASS" if not FAILS else "%d FAILED -> %s" % (len(FAILS), FAILS)))
sys.exit(1 if FAILS else 0)
