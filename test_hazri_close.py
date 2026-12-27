#!/usr/bin/env python3
"""Storing a night, and a gate check's stamps, over an in-memory source: no server, no database.

crew-hazri-contract.md §2 (the first night), §8 and §9. What this file holds, each because getting it wrong is silent:

  * A gate check's board and receipt are the server's, and so is its night, but for a check that sat on the phone
    after the night it was started in had ended: that one keeps its own night. A forged stamp never decides any.
  * A stored night is written once, from the entries that had reached the server by its end.
  * A failure costs no request and is tried again, and /health says so from what is stored.

    python3 test_hazri_close.py
"""
import copy
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import hazri_close as C  # noqa: E402
import hazri_rules as R  # noqa: E402

fails = []
MIN, HOUR = 60000, 3600000


def check(name, ok, detail=""):
    print(("  ok   " if ok else "  FAIL ") + name + ("" if ok else "  %s" % (detail,)))
    if not ok:
        fails.append(name)


def eq(name, got, want):
    check(name, got == want, "wanted %r, got %r" % (want, got))


class Src:
    def __init__(self, first=None):
        self.first, self.nights, self.calls, self.broken = first, {}, 0, False
        self.locked, self.unlocked_reads = False, []
        self.people = [{"id": "c1", "name": "Test Arun", "crewRole": "driver", "busId": "b1", "driverSlot": 1},
                       {"id": "c2", "name": "Test Bala", "crewRole": "conductor", "busId": "b1"}]
        self.ticks, self.gate, self.marks = None, [], []

    def first_night(self):
        self.calls += 1
        return self.first

    def set_first_night(self, date):
        self.calls += 1
        self.first = self.first or date
        return self.first

    def lock(self):
        self.calls += 1
        self.locked = True

    def last_stored(self):
        self.calls += 1
        if not self.locked:
            self.unlocked_reads.append("last_stored")
        return max(self.nights) if self.nights else None

    def exists(self, night):
        self.calls += 1
        return night in self.nights

    def stored_count(self, first, last):
        self.calls += 1
        return sum(1 for n in self.nights if first <= n <= last)

    def stored_nights(self, first, last):
        self.calls += 1
        if not self.locked:
            self.unlocked_reads.append("stored_nights")
        return sorted(n for n in self.nights if first <= n <= last)

    def crew(self):
        self.calls += 1
        if self.broken:
            raise KeyError("boom")
        return copy.deepcopy(self.people)

    def logins(self):
        self.calls += 1
        return {}

    def buses(self):
        self.calls += 1
        return [{"id": "b1", "regNo": "KA01AB0001"}]

    def nightlist(self, night):
        self.calls += 1
        return copy.deepcopy(self.ticks)

    def checks(self, night):
        self.calls += 1
        return copy.deepcopy(self.gate)

    def entries(self, night):
        self.calls += 1
        return [copy.deepcopy(e) for e in self.marks if e["night"] == night]

    def write(self, night, record):
        self.calls += 1
        if not self.locked:
            raise RuntimeError("written without the lock")
        self.nights[night] = record


D = "2026-12-26"
END = R.night_end(D)
ONE_AM = 1798313400000      # 27 Dec 2026 01:00 IST
CREW = Src().people
BOARD = {"d1": "c1", "d2": None, "con": "c2", "over": []}
EMPTY = {"d1": None, "d2": None, "con": None, "over": []}

# ---- 1. first receipt ----
for label, started in (("on time", ONE_AM), ("4 minutes fast", ONE_AM + 4 * MIN),
                       ("15 minutes slow", ONE_AM - 15 * MIN), ("the day before", ONE_AM - 24 * HOUR)):
    data = {"busId": "b1", "status": "open", "startedAt": started}
    C.stamp_gate(data, None, CREW, ONE_AM)
    eq("1. stamps come from now, phone " + label,
       [data.get(k) for k in C.GATE_STAMPS], [D, ONE_AM, BOARD, ONE_AM])
data = {"busId": "b9", "status": "open"}
C.stamp_gate(data, None, CREW, ONE_AM)
eq("1. a bus with nobody on it has empty seats", data["board"], EMPTY)
# A check that sat on the phone (it went dark after the selfie): the night it was started in has ended by the time it
# arrives, and it is not the next night's check. Its board is still read at the server's time.
NINE_PM, SEVEN_AM = ONE_AM - 4 * HOUR, END + HOUR          # 26 Dec 21:00 IST, 27 Dec 07:00 IST
for label, started, now, want in (
        ("started 21:00, first received 07:00: the night it was started in", NINE_PM, SEVEN_AM, D),
        ("4 minutes slow, 2 minutes after 06:00: the server's night", END - 2 * MIN, END + 2 * MIN, R.add_nights(D, 1)),
        ("a whole day behind at 07:00: the server's night", SEVEN_AM - 24 * HOUR, SEVEN_AM, R.add_nights(D, 1)),
        ("received 21 hours after it was started: the server's night", NINE_PM, NINE_PM + 21 * HOUR,
         R.add_nights(D, 1))):
    data = {"busId": "b1", "status": "released", "startedAt": started}
    C.stamp_gate(data, None, CREW, now)
    eq("1. " + label, [data.get(k) for k in C.GATE_STAMPS], [want, now, BOARD, now])

# ---- 2. later writes ----
old = {"busId": "b1", "status": "open"}
C.stamp_gate(old, None, CREW, ONE_AM)
moved = [CREW[1]]
same = {"busId": "b1", "status": "open", "night": "2000-01-01", "receivedAt": 1, "board": EMPTY, "boardAt": 2}
C.restore_gate_stamps(same, old)
eq("2. forged stamps are replaced by the stored ones", same, old)
C.stamp_gate(same, old, moved, ONE_AM + HOUR)
eq("2. the same status keeps the stored board", [same["board"], same["boardAt"]], [BOARD, ONE_AM])
released = dict(same, status="released")
C.stamp_gate(released, old, moved, ONE_AM + 24 * HOUR)
eq("2. a status change reads the board again", [released["board"], released["boardAt"]],
   [{"d1": None, "d2": None, "con": "c2", "over": []}, ONE_AM + 24 * HOUR])
eq("2. and keeps the night and the receipt", [released["night"], released["receivedAt"]], [D, ONE_AM])
forged = {"busId": "b1", "night": D, "receivedAt": 1, "board": EMPTY, "boardAt": 2}
C.restore_gate_stamps(forged, None)
eq("2. with no stored check they are removed", forged, {"busId": "b1"})
partly = {"night": D, "board": EMPTY}
C.restore_gate_stamps(partly, {"startedAt": 5})
eq("2. a check from before this build gains none from the phone", partly, {})

# ---- 3. which nights are due ----
eq("3. nothing on the first night itself", C.due_nights(ONE_AM, D, set()), [])
eq("3. one night once it has ended", C.due_nights(END, D, set()), [D])
later = R.night_start(R.add_nights(D, 10))
first7 = C.due_nights(later, D, set())
eq("3. a gap of ten gives seven, oldest first", first7, [R.add_nights(D, k) for k in range(7)])
eq("3. then the other three", C.due_nights(later, D, set(first7)), [R.add_nights(D, k) for k in range(7, 10)])
eq("3. nothing before the first night", C.due_nights(later, R.add_nights(D, 9), {R.add_nights(D, 2)}),
   [R.add_nights(D, 9)])
eq("3. nothing with no first night", C.due_nights(later, None, set()), [])
eq("3. nights with no record before the first one stored, when the first night was moved earlier",
   C.due_nights(later, R.add_nights(D, -2), {R.add_nights(D, k) for k in range(10)}),
   [R.add_nights(D, -2), R.add_nights(D, -1)])
eq("3. how many nights, both ends counted", [C.nights_between(D, D), C.nights_between("2026-12-31", "2027-01-02"),
                                             C.nights_between(D, R.add_nights(D, -1))], [1, 3, 0])


# ---- 4. the record ----
def entry(eid, received, mark):
    return {"id": "hz-%s-%s" % (D, eid), "night": D, "crewId": "c1", "mark": mark, "over": [],
            "madeAt": received, "receivedAt": received}


src = Src(D)
src.marks = [entry("aaaa", END - 1, "leave"), entry("bbbb", END, "absent")]
src.gate = [{"id": "g1", "busId": "b1", "status": "released", "night": D, "board": BOARD, "boardAt": ONE_AM},
            {"id": "g2", "busId": "b1", "status": "released", "startedAt": ONE_AM + 24 * HOUR}]
rec = C.build_night(src, D, END + HOUR)
eq("4. only entries received before the end are read and listed", rec["entries"], ["hz-%s-aaaa" % D])
eq("4. and only they decide the mark", rec["people"]["c1"]["mark"], "leave")
eq("4. a check of another night is left out", [c["id"] for c in rec["buses"]["b1"]["checks"]], ["g1"])
eq("4. the keys of contract 3.2", sorted(rec), sorted(
    ["id", "night", "rules", "at", "endAt", "storedAt", "listSet", "list", "entries", "people", "buses", "items",
     "counts", "busCounts"]))
eq("4. id, times", [rec["id"], rec["at"], rec["endAt"], rec["storedAt"]],
   ["hn-" + D, R.night_start(D), END, END + HOUR])
eq("4. an hour after the end is not late", "storedLate" in rec, False)
eq("4. more than an hour is", C.build_night(src, D, END + HOUR + 1).get("storedLate"), True)

# ---- 5. close_due ----
src, memo = Src(), C.Memo()
eq("5. the first call sets the first night and stores nothing", C.close_due(src, ONE_AM, memo), ([], None))
eq("5. which is the running night", src.first, D)
eq("5. the ended night is stored", C.close_due(src, END, memo), ([D], None))
calls = src.calls
eq("5. it was stored under the lock, taken before what to store was read", (src.locked, src.unlocked_reads),
   (True, []))
eq("5. a second call stores nothing", C.close_due(src, END + MIN, memo), ([], None))
eq("5. and asks the source nothing", src.calls, calls)
eq("5. a fresh container stores nothing either", C.close_due(src, END + MIN, C.Memo()), ([], None))
eq("5. having read the first night and one count", src.calls - calls, 2)

src, memo = Src(D), C.Memo()
src.broken = True
eq("5. a failure is returned as its type", C.close_due(src, END, memo), ([], "KeyError"))
eq("5. it waits a minute", memo.wait_until, END + MIN)
eq("5. and stores nothing", src.nights, {})
src.broken, calls = False, src.calls
eq("5. a call before then does nothing", C.close_due(src, END + MIN - 1, memo), ([], None))
eq("5. not even a read", src.calls, calls)
eq("5. after it, it retries and stores", C.close_due(src, END + MIN, memo), ([D], None))

src, memo = Src(D), C.Memo()
eq("5. a long gap is stored seven at a time", len(C.close_due(src, later, memo)[0]), 7)
eq("5. and the rest on the next call", len(C.close_due(src, later, memo)[0]), 3)

# The owner moves HAZRI_FIRST_NIGHT earlier than the nights already stored (contract §2, §14): the nights between have
# no stored record, and §9 stores every night from the first that has none (review the-data-2).
src, memo = Src(D), C.Memo()
C.close_due(src, later, memo)
C.close_due(src, later, memo)
src.first, src.locked, memo = R.add_nights(D, -9), False, C.Memo()      # a setting changes with a fresh container
eq("5. the first night moved earlier: the seven oldest nights without a record are stored",
   C.close_due(src, later, memo), ([R.add_nights(D, k) for k in range(-9, -2)], None))
eq("5. and the other two on the next call", C.close_due(src, later, memo), ([R.add_nights(D, -2), R.add_nights(D, -1)],
                                                                             None))
eq("5. then nothing", C.close_due(src, later, memo), ([], None))
calls = src.calls
eq("5. and after that the source is asked nothing", [C.close_due(src, later + MIN, memo), src.calls - calls],
   [([], None), 0])

# ---- 6. health ----
src = Src(D)
eq("6. ten minutes past 06:00 is still ok", C.health(src, END + 10 * MIN),
   {"first": D, "last": None, "due": D, "behind": 1, "ok": True})
eq("6. twenty minutes past is not", C.health(src, END + 20 * MIN)["ok"], False)
C.close_due(src, END + 20 * MIN, C.Memo())
eq("6. once stored it is ok again", C.health(src, END + 20 * MIN),
   {"first": D, "last": D, "due": D, "behind": 0, "ok": True})
eq("6. a night missed for a day is not excused by a new morning",
   C.health(Src(D), END + 24 * HOUR + 10 * MIN)["ok"], False)
eq("6. no first night on record is not ok", C.health(Src(), END)["ok"], False)
src = Src(D)
C.close_due(src, END + 24 * HOUR, C.Memo())
src.first = R.add_nights(D, -3)
eq("6. the first night moved three earlier: three behind, and not ok", C.health(src, END + 24 * HOUR),
   {"first": R.add_nights(D, -3), "last": R.add_nights(D, 1), "due": R.add_nights(D, 1), "behind": 3, "ok": False})

# ---- 7. what the contract and the UX say of this file ----
# They said a check's night was always the server's and its startedAt never read, and that the first call read one row
# under _base_rev, for two rounds after the code had changed. The numbers in the words are this file's.
PLAN = os.path.join(os.path.dirname(os.path.abspath(__file__)), "docs", "v2", "plan")
contract = open(os.path.join(PLAN, "crew-hazri-contract.md"), encoding="utf-8").read()
ux = open(os.path.join(PLAN, "crew-hazri-ux.md"), encoding="utf-8").read()
s8 = contract.split("\n## 8. ")[1].split("\n## 9. ")[0]
s9 = contract.split("\n## 9. ")[1].split("\n## 10. ")[0]
row = next((ln for ln in contract.split("\n## 15. ")[1].splitlines() if "15 minutes fast" in ln), "")
two = ux.split("**Two people at once.**")[1].split("\n\n")[0]
check("7. the numbers the words give are this file's", R.TRUST_MS == 10 * 60000 and C._HELD_CHECK_MS == 20 * 3600000)
check("7. contract 8: the night of a check that sat on the phone, its ten minutes and twenty hours",
      "night_at_receipt" in s8 and "10 minutes" in s8 and "20 hours" in s8)
check("7. contract 15: stamp_gate is not said never to read startedAt", "never `startedAt`" not in row and "sat on the phone" in row, row)
check("7. UX 6: a check's night is not said always to be the server's clock",
      "ten minutes" in two and "twenty hours" in two and "always the server's clock: a phone" not in two, two)
check("7. contract 9: the lock before what to store is read, the range count, and behind from the first night",
      "src.lock()" in s9 and "range" in s9 and "one primary-key row" not in s9 and "wherever" in s9)

print("%d failed" % len(fails) if fails else "all passed")
sys.exit(1 if fails else 0)
