"""Which buses are in service, and which of them are due an insurance reminder --
stdlib only, no database, no server.

`docs/v2/plan/insurance-tracker-owner-answers.md` §1 and §5 are the spec. The
office login does not read fuel, and the WhatsApp reminder runs on the server, so
"is this bus running" is worked out here, once, for both: sync_server reads the
records and the GPS feed and hands them over as plain dicts. Nothing here imports
sync_server: it imports this.

Nothing here sends anything or remembers what was sent. due_reminders is told
which keys have gone, and the caller records a key only after its send succeeded.
"""
import re

import claim_mail

DAY_MS = 86_400_000
_IST_MS = 19_800_000                 # 5 h 30 min
ACTIVE_DAYS = 30
SOURCES = ("gps", "fuel", "redbus")
# Days before a policy runs out on which a reminder goes, the nearest first.
THRESHOLDS = (15, 45)
SEND_FROM_H, SEND_UNTIL_H = 9, 20    # IST: from 09:00 up to, not including, 20:00
# A template's text is at most 1,024 characters in all, the approved words included, and Meta refuses the whole
# message over that. The buses past it go in the next run's message.
LIST_MAX = 700

# A phone's clock runs a little ahead; a fill dated next year is a typing mistake, and must not keep a bus in
# service until next year.
_AHEAD_MS = DAY_MS

# [0-9] and [A-Za-z], never \d or \w: those also match other scripts' digits and letters. Whatever separates the
# groups ("MP-44 ZD.471") is ignored. The registration is read from the START of the name and what follows is
# ignored ("NL07B0684 - hault" is a running bus whose only record is written so), except a fifth digit, which
# makes it something other than a registration.
_REG = re.compile(r"\s*([A-Za-z]{2})[\W_]*([0-9]{1,2})[\W_]*([A-Za-z]{1,3})[\W_]*([0-9]{1,4})(?![0-9])")


def canon_reg(s):
    """'mp 44 zd 471' -> 'MP44ZD0471': state, two-digit district, series, four-digit number. None when the name
    does not start with a registration ('1217', '')."""
    m = _REG.match(s) if isinstance(s, str) else None
    if not m:
        return None
    state, district, series, number = m.groups()
    return (state + district.zfill(2) + series + number.zfill(4)).upper()


def _num(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def _live(recs):
    return [r for r in recs or [] if isinstance(r, dict) and not r.get("_deleted")]


def _day_no(ms):
    """The IST calendar day `ms` falls on, counted from 1970."""
    return int((ms + _IST_MS) // DAY_MS)


def marked_off(policies):
    """The ids of the bus records marked as no bus on the road: sold, scrapped, a duplicate."""
    return {p["busId"] for p in policies
            if p.get("kind") == "off" and p.get("on") is True and isinstance(p.get("busId"), str)}


def active_buses(buses, fuel, rbassign, gps, now_ms, days=ACTIVE_DAYS, off=()):
    """The buses seen in the last `days` days, one row per registration, sorted by it:
    {busId, reg, sources, lastSeen}. busId is None for a bus that is running and has no live record.

    `buses`, `fuel` and `rbassign` are records; `gps` is {reg, lastPing}; `off` is marked_off()'s."""
    seen = {}                                   # reg -> {source: the latest ms it was seen there}

    def saw(reg, source, at):
        if reg and at is not None:
            got = seen.setdefault(reg, {})
            got[source] = max(got.get(source, 0), int(at))

    def recent(at):
        return _num(at) and now_ms - days * DAY_MS <= at <= now_ms + _AHEAD_MS

    records, reg_of = {}, {}                    # reg -> its live records; bus id -> reg
    for b in _live(buses):
        reg = canon_reg(b.get("regNo"))
        if reg and isinstance(b.get("id"), str):
            records.setdefault(reg, []).append(b)
            reg_of[b["id"]] = reg

    fuelled = set()
    for f in _live(fuel):
        bus = f.get("busId")
        if recent(f.get("at")) and isinstance(bus, str) and bus in reg_of:
            fuelled.add(bus)
            saw(reg_of[bus], "fuel", f["at"])

    # The day an assignment is for decides; the time redBus showed the bus is what is reported, when it is kept.
    # Days are compared as text, which orders them, so the years of old assignments are not parsed to be passed over.
    first, last = claim_mail.iso_day(now_ms - days * DAY_MS), claim_mail.iso_day(now_ms + _AHEAD_MS)
    for a in _live(rbassign):
        date = a.get("date")
        day = claim_mail.day_ms(date) if isinstance(date, str) and first <= date[:10] <= last else None
        if day is None:
            continue
        for o in a.get("obs") or []:
            if isinstance(o, dict):
                saw(canon_reg(o.get("vehicleNo")), "redbus", o["at"] if recent(o.get("at")) else day)

    for g in gps or []:
        if isinstance(g, dict) and recent(g.get("lastPing")):
            saw(canon_reg(g.get("reg")), "gps", g["lastPing"])

    out = []
    for reg in sorted(seen):
        # Two live records for one bus (RJ14PF0207 and RJ14PF207): one marked as the duplicate is not it, though it may be
        # the one people fuel: named here, it kept the bus out of the reminders and the Inbox when its policy ran out.
        # Then the one being fuelled is the one in use, then the one written as the plate is, then the lowest id, so
        # every answer names the same one.
        same = sorted(records.get(reg, ()),
                      key=lambda b: (b["id"] in off, b["id"] not in fuelled, b.get("regNo") != reg, b["id"]))
        out.append({"busId": same[0]["id"] if same else None, "reg": reg,
                    "sources": [s for s in SOURCES if s in seen[reg]], "lastSeen": max(seen[reg].values())})
    return out


# ------------------------------------------------------------------ the WhatsApp reminder

def in_send_window(now_ms):
    return SEND_FROM_H * 3_600_000 <= (now_ms + _IST_MS) % DAY_MS < SEND_UNTIL_H * 3_600_000


def reminder_key(bus_id, expiry, threshold):
    """What a reminder is sent once for. A renewal brings a new expiry, so a new key."""
    return "%s|%s|%d" % (bus_id, expiry, threshold)


def due_reminders(active, buses, sent_keys, now_ms):
    """The reminders due now and not in `sent_keys`, the soonest to run out first:
    {busId, reg, expiry 'YYYY-MM-DD', days, threshold, key}. One per bus at most.

    The policy is the Insurance paper that runs out last (claim_mail.paper_in_force, the server's copy of
    Policy.stateOf's rule). A bus first seen inside 15 days gets the 15-day reminder alone, not both at once. One
    already expired is not reminded: Attention carries it."""
    by_id = {b.get("id"): b for b in _live(buses)}
    out = []
    for a in active or []:
        paper = claim_mail.paper_in_force(by_id.get(a.get("busId")))
        ends = claim_mail.day_ms((paper or {}).get("expiry"))
        if ends is None:
            continue
        left = _day_no(ends) - _day_no(now_ms)
        threshold = next((t for t in THRESHOLDS if 0 <= left <= t), None)
        if threshold is None:
            continue
        expiry = claim_mail.iso_day(ends)
        key = reminder_key(a["busId"], expiry, threshold)
        if key not in sent_keys:
            out.append({"busId": a["busId"], "reg": a["reg"], "expiry": expiry, "days": left,
                        "threshold": threshold, "key": key})
    return sorted(out, key=lambda d: (d["days"], d["reg"]))


def _line(d):
    left = "today" if d["days"] == 0 else "1 day left" if d["days"] == 1 else "%d days left" % d["days"]
    return "%s on %s (%s)" % (d["reg"], claim_mail.fmt_date(claim_mail.day_ms(d["expiry"])), left)


def one_message(due):
    """(the reminders that fit one message, its two template parameters [count, list]).

    The list is one line: Meta refuses a parameter with a line break or a tab in it. What does not fit is left
    out of both, so the caller does not record it and the next run sends it."""
    batch, text = [], ""
    for d in due:
        more = text + ("; " if text else "") + _line(d)
        if batch and len(more) > LIST_MAX:
            break
        batch.append(d)
        text = more
    return batch, [str(len(batch)), text]


def recipients(env_value):
    """(numbers, how many entries are not one) from INSURANCE_WA_TO's comma-separated text, in the form WhatsApp
    takes: digits with the country code. A ten-digit number is an Indian mobile written without its 91."""
    good, bad = [], 0
    for item in (env_value or "").split(","):
        if not item.strip():
            continue
        n = re.sub(r"[^0-9]", "", item)
        n = "91" + n if len(n) == 10 else n
        if not 11 <= len(n) <= 15:
            bad += 1
        elif n not in good:
            good.append(n)
    return good, bad
