"""The old-claim rules, server side: what an old tracker's claim must look like to be brought in, and the records
it becomes. Pure: no database, no clock (`now_ms` and `today` are arguments), standard library plus the three
modules below. old-claims-in-app-contract.md sections 2.1, 2.2, 4.1, 4.2, 4.3 and 7.3.

Why each rule is what it is:

  * The ids come from the tracker's id and nothing else (`cl-old-<id>`, `old-<id>`, `cn-old-<id>`). The same tracker
    row always gives the same three ids, so "is it already in" is one lookup of one id, and a replay of a lost
    answer changes nothing. Case is kept: two tracker ids that differ only by case are two claims.
  * Only open claims come in (the owner's decision of 26 Dec): settled, closed and repudiated are refused
    `not_open`, compared trimmed and lower-cased, because the tracker's codes were typed by hand.
  * `judge` answers in the contract's nine-row order and the first row that holds answers. The device's preview
    (`ClaimRules.oldJudge`) walks the same order, so a claim is in the same group on the device and in the result.
    test_old_claims_terms.json holds both halves to the same cases.
  * A Drive value that is not a Drive id is dropped and reported, never a refusal: a bad link must not keep a real
    claim out (UX 6). Every other bad value is a refusal, in the words a push would give for the same step
    (`insurance_rules.step_problem`), because a person reads both.
  * Every `by` is the importer and every `at` and `updatedAt` is the one `now_ms` of the batch. That equality is
    what lets the device say "picked up" with a strict `>` (contract 4.3): anything written later is greater,
    anything the import wrote is not.
  * Days are India days. The tracker has a day, not a time, so the day is stored as 00:00 IST, and the screens
    show it as a day only.

[0-9] and [A-Za-z], never \\d or \\w: they match other scripts' digits and letters (insurance_jobs._REG). fullmatch,
never `$`: `$` also matches before a trailing newline.
"""
import re

from claim_mail import day_ms, fmt_date, iso_day
from insurance_jobs import canon_reg
from insurance_rules import NOTE_MAX, is_day, step_problem

TOLD_BEFORE = "before"
CLOSED_STAGES = ("settled", "closed", "repudiated")
BATCH_MAX = 50

_ORG = "mahalaxmi"
_IST_MS = 19_800_000          # 5 h 30 min: 00:00 IST of a day is its 00:00 UTC minus this
_TRACKER_ID = re.compile(r"[A-Za-z0-9][A-Za-z0-9_-]{1,59}")
_DRIVE_ID = re.compile(r"[A-Za-z0-9_-]{10,100}")
_DAY_WORDS = "the date must be a real day, as YYYY-MM-DD"
_ID_WORDS = "trackerId: the tracker id must be 2 to 60 letters, digits, - or _"
_NOT_A_CLAIM = "this is not a claim record"
# A date step_problem accepts, so that asking it about an amount alone is not refused for the date.
_ANY_DAY = "2000-01-01"


# ------------------------------------------------------------------ small rules

def tracker_id_ok(s):
    """The tracker id rule (contract 2.1), after trimming. Case is kept."""
    return isinstance(s, str) and bool(_TRACKER_ID.fullmatch(s.strip()))


def old_claim_id(tid):
    return "cl-old-" + tid.strip() if tracker_id_ok(tid) else None


def old_incident_id(tid):
    return "old-" + tid.strip() if tracker_id_ok(tid) else None


def old_note_id(tid):
    return "cn-old-" + tid.strip() if tracker_id_ok(tid) else None


def is_old_claim_id(cid):
    return isinstance(cid, str) and cid.startswith("cl-old-")


def drive_id_ok(v):
    """A Drive id as stored: the bare id, 10..100 of [A-Za-z0-9_-]. Never a URL."""
    return isinstance(v, str) and bool(_DRIVE_ID.fullmatch(v))


def is_open_stage(stage):
    """False for the three closed stages, trimmed and lower-cased. Not a string is not an open stage."""
    return isinstance(stage, str) and stage.strip().lower() not in CLOSED_STAGES


def claim_no_key(no):
    """What two claim numbers are compared by: trimmed, upper-cased. "" for none."""
    return no.strip().upper() if isinstance(no, str) else ""


def _live(recs):
    return [r for r in recs or [] if isinstance(r, dict) and not r.get("_deleted")]


def bus_for(vehicle, buses):
    """The busId a tracker's vehicle text names, or None (contract 2.1). One live bus: that one. Several: the one
    whose regNo is already written canonically, else the lowest id. A bus is never created."""
    reg = canon_reg(vehicle.strip() if isinstance(vehicle, str) else vehicle)
    if not reg:
        return None
    hits = [b for b in _live(buses) if isinstance(b.get("id"), str) and canon_reg(b.get("regNo")) == reg]
    if not hits:
        return None
    return min(hits, key=lambda b: (b.get("regNo") != reg, b["id"]))["id"]


def _day_of_ms(ms):
    """The India day an instant falls on, 'YYYY-MM-DD'."""
    import datetime
    return (datetime.datetime(1970, 1, 1) + datetime.timedelta(milliseconds=ms + _IST_MS)).strftime("%Y-%m-%d")


def _ms_of_day(day):
    return day_ms(day) - _IST_MS


# ------------------------------------------------------------------ the item, key by key

def _t(v):
    return v.strip() if isinstance(v, str) else v


def _text(v, hi, lo=0):
    return isinstance(v, str) and lo <= len(v.strip()) <= hi


def _day_or_none(v):
    return v is None or is_day(_t(v))


def _text_key(key, hi, what):
    def check(item):
        v = item.get(key)
        if v is not None and not _text(v, hi):
            return "%s: %s is at most %d characters" % (key, what, hi)
    return check


def _list_problem(item, key, most, hi):
    v = item.get(key)
    if v is None:
        return None
    if not isinstance(v, list) or len(v) > most:
        return "%s: at most %d entries" % (key, most)
    if not all(_text(x, hi, 1) for x in v):
        return "%s: each entry is 1 to %d characters" % (key, hi)
    return None


def _surveyor_problem(item):
    v = item.get("surveyor")
    if v is None:
        return None
    if isinstance(v, dict):
        v = {"name": _t(v.get("name")), "phone": _t(v.get("phone", "")), "date": None}
    return step_problem("survey", v)


def _amount_problem(item):
    v = item.get("amountClaimed")
    if v is None:
        return None
    why = step_problem("estimate", {"amount": v, "date": _ANY_DAY})
    if why:
        # step_problem's words, under the key the device sent (contract 2.2 row 3's own example).
        return "amountClaimed: " + why.split(": ", 1)[1]
    return None


def _next_problem(item):
    v = item.get("nextAction")
    if v is None:
        return None
    if not isinstance(v, dict):
        return "nextAction: this is not a next action"
    if not _text(v.get("text"), NOTE_MAX, 1):
        return "nextAction: the text is 1 to %d characters" % NOTE_MAX
    if not _day_or_none(v.get("due")):
        return "nextAction: the due day must be a real day, as YYYY-MM-DD"
    g = v.get("grievance")
    if g is None:
        return None
    if not isinstance(g, dict):
        return "nextAction: the grievance is not a record"
    if g.get("token") is not None and not _text(g["token"], 60):
        return "nextAction: the grievance token is at most 60 characters"
    if not _day_or_none(g.get("filed")) or not _day_or_none(g.get("replyDue")):
        return "nextAction: the grievance days must be real days, as YYYY-MM-DD"
    return None


def _day_key(key):
    def check(item):
        if not _day_or_none(item.get(key)):
            return "%s: %s" % (key, _DAY_WORDS)
    return check


def _link_key(key):
    def check(item):
        v = item.get(key)
        if v is not None and not isinstance(v, str):
            return "%s: a Drive id is text" % key
    return check


def _stage_problem(item):
    if not _text(item.get("stage"), 40, 1):
        return "stage: the stage is 1 to 40 characters"


def _told_on_type(item):
    v = item.get("toldOn")
    if v is not None and not is_day(_t(v)):
        return "toldOn: " + _DAY_WORDS


def _claim_no_problem(item):
    v = item.get("claimNo")
    if v is not None and not _text(v, 60):
        return "claimNo: the claim number is at most 60 characters"


# Contract 2.1's table order: the first key that is wrong is the one named.
_KEYS = (
    ("stage", _stage_problem),
    ("toldOn", _told_on_type),
    ("registeredOn", _day_key("registeredOn")),
    ("accidentDay", _day_key("accidentDay")),
    ("vehicle", _text_key("vehicle", 40, "the vehicle")),
    ("place", _text_key("place", 200, "the place")),
    ("claimNo", _claim_no_problem),
    ("insurer", _text_key("insurer", 120, "the insurer")),
    ("office", _text_key("office", 120, "the office")),
    ("workshop", _text_key("workshop", 120, "the workshop")),
    ("policyNo", _text_key("policyNo", 60, "the policy number")),
    ("driver", _text_key("driver", 80, "the driver")),
    ("mode", lambda i: _list_problem(i, "mode", 5, 20)),
    ("docsPending", lambda i: _list_problem(i, "docsPending", 30, 200)),
    ("lastMailOn", _day_key("lastMailOn")),
    ("fileId", _link_key("fileId")),
    ("folderId", _link_key("folderId")),
    ("surveyor", _surveyor_problem),
    ("amountClaimed", _amount_problem),
    ("nextAction", _next_problem),
)


def item_problem(item, today):
    """`(field, reason)` for contract 2.2 rows 1 and 3, or None. `today` is the India day the caller reads; the
    "later than today" rows are `judge`'s, not this."""
    if not isinstance(item, dict):
        return "trackerId", _NOT_A_CLAIM
    if not tracker_id_ok(item.get("trackerId")):
        return "trackerId", _ID_WORDS
    for key, check in _KEYS:
        why = check(item)
        if why:
            return key, why
    return None


# ------------------------------------------------------------------ the nine rows

def _refuse(code, reason, field=None, match=None):
    return {"outcome": "refused", "code": code, "reason": reason, "field": field, "match": match}


def _same_number(key, claims, buses):
    """The live, non-old claim that already carries this number, or None. Several: the lowest id."""
    hits = [c for c in _live(claims) if isinstance(c.get("id"), str) and not is_old_claim_id(c["id"])
            and claim_no_key(c.get("claimNo")) == key]
    if not hits:
        return None
    c = min(hits, key=lambda r: r["id"])
    bus = next((b for b in _live(buses) if b.get("id") == c.get("busId")), None)
    reg = bus.get("regNo") if bus and isinstance(bus.get("regNo"), str) else None
    at = c.get("accidentAt")
    known = isinstance(at, (int, float)) and not isinstance(at, bool)
    return c["id"], reg, iso_day(at) if known else None, fmt_date(at) if known else "day not known"


def judge(item, ctx):
    """Contract 2.2, nine rows, the first that holds answering:
    `{outcome, code, reason, field, match}`. `ctx` = {exists: ids on the server, seen: ids already added in this
    batch (grown here when this one is added), claims: live non-old claims, buses, today: India day}."""
    today = ctx.get("today")
    problem = item_problem(item, today)
    if problem and problem[0] == "trackerId":                                          # 1
        return _refuse("bad_record", problem[1], "trackerId")
    cid = old_claim_id(item["trackerId"])
    seen = ctx.get("seen")
    if cid in (ctx.get("exists") or ()) or (seen is not None and cid in seen):       # 2
        return {"outcome": "already", "code": None, "reason": None, "field": None, "match": None}
    if problem:                                                                        # 3
        return _refuse("bad_record", problem[1], problem[0])
    stage = item["stage"].strip().lower()
    if not is_open_stage(stage):                                                       # 4
        return _refuse("not_open", "not open: the tracker has it as " + stage, "stage")
    # Row 5 (no_told_date) is gone: a real claim the insurer knows, with no told day in the tracker, comes in
    # with its told day unknown (contract 2.1).
    told = _t(item.get("toldOn"))
    if told is not None and told > today:                                                                 # 6
        return _refuse("told_later", "the day the insurer was told is later than today")
    acc = _t(item.get("accidentDay"))
    if acc is not None and acc > today:                                                # 7
        return _refuse("accident_later", "the accident day is later than today")
    no = _t(item.get("claimNo"))
    hit = _same_number(claim_no_key(no), ctx.get("claims"), ctx.get("buses")) if claim_no_key(no) else None
    if hit:                                                                            # 8
        claim_id, reg, day, said = hit
        return _refuse("same_claim_no", "claim number %s is already on the claim for %s, accident %s"
                       % (no, reg or "no bus", said), None,
                       {"claimId": claim_id, "reg": reg, "accidentDay": day})
    if seen is not None:                                                               # 9
        seen.add(cid)
    return {"outcome": "added", "code": None, "reason": None, "field": None, "match": None}


# ------------------------------------------------------------------ the records

def _s(v):
    return v.strip() if isinstance(v, str) else ""


def build(item, actor, now_ms, buses):
    """`(claim, note or None, links_off)` for one item `judge` answered `added` (contract 4.1, 4.2). Every by is
    the actor's id; every at and updatedAt is `now_ms`, the one number of the batch (4.3)."""
    uid = actor["id"]
    tid = item["trackerId"].strip()
    vehicle = _s(item.get("vehicle"))
    told = _t(item.get("toldOn")) or None          # None: the tracker holds no told day
    acc = _t(item.get("accidentDay")) or None
    no = _s(item.get("claimNo"))
    links, links_off = {}, []
    for key, name in (("fileId", "file"), ("folderId", "folder")):
        v = _s(item.get(key))
        links[key] = v if drive_id_ok(v) else None
        if v and links[key] is None:
            links_off.append(name)

    claim = {"id": old_claim_id(tid), "incidentId": old_incident_id(tid)}
    bus = bus_for(vehicle, buses)
    if bus:
        claim["busId"] = bus
    if acc:
        claim["accidentAt"] = _ms_of_day(acc)
    claim["place"] = _s(item.get("place"))
    # No told day: the claim is still told (every "is it open" rule reads toldOtherWayAt), at the import's own time, and
    # before.toldOn is null so no screen draws that time as a day.
    claim["toldOtherWayAt"] = _ms_of_day(told) if told else now_ms
    claim["toldHow"] = TOLD_BEFORE
    claim["toldOtherWayBy"] = None
    if no:
        claim["claimNo"] = no
        claim["claimNoBy"] = uid
        claim["claimNoAt"] = now_ms
    sv = item.get("surveyor")
    if isinstance(sv, dict):
        claim["survey"] = {"name": _s(sv.get("name")), "phone": _s(sv.get("phone")), "date": None,
                           "by": uid, "at": now_ms}
    if item.get("amountClaimed") is not None:
        claim["estimate"] = {"amount": item["amountClaimed"],
                             "date": _t(item.get("registeredOn")) or told or acc or _day_of_ms(now_ms), "by": uid, "at": now_ms}
    claim["before"] = {
        "trackerId": tid,
        "vehicle": vehicle,
        "reg": canon_reg(vehicle),
        "insurer": _s(item.get("insurer")),
        "office": _s(item.get("office")),
        "policyNo": _s(item.get("policyNo")),
        "driver": _s(item.get("driver")),
        "workshop": _s(item.get("workshop")),
        "mode": [x.strip().lower() for x in item.get("mode") or []],
        "stage": item["stage"].strip().lower(),
        "docsPending": [x.strip() for x in item.get("docsPending") or []],
        "lastMailOn": _t(item.get("lastMailOn")) or None,
        "accidentDay": acc,
        "toldOn": told,
        "fileId": links["fileId"],
        "folderId": links["folderId"],
        "by": uid,
        "at": now_ms,
    }
    claim["updatedAt"] = now_ms
    claim["_by"] = uid
    claim["_byRole"] = actor.get("role")
    claim["_org"] = _ORG
    claim["_createdBy"] = uid
    claim["_createdRole"] = actor.get("role")

    note = None
    na = item.get("nextAction")
    if isinstance(na, dict):
        g = na.get("grievance")
        due = _t(na.get("due")) or (_t(g.get("replyDue")) if isinstance(g, dict) else None) or None
        note = {"id": old_note_id(tid), "claimId": claim["id"], "incidentId": claim["incidentId"],
                "text": na["text"].strip(), "lookAgain": due, "from": TOLD_BEFORE}
        if isinstance(g, dict):
            note["grievance"] = {"token": _s(g.get("token")), "filed": _t(g.get("filed")) or None,
                                 "replyDue": _t(g.get("replyDue")) or None}
        note["by"] = uid
        note["at"] = now_ms
    return claim, note, links_off
