"""The insurance tracker's write rules -- stdlib only, no database, no server.

`insurance-tracker-contract.md` §6 is the spec. Every rule the feature adds to
/push lives here as a pure function over dicts, so sync_server.py's part is a
few dispatch lines and each rule is testable without a connection (the
claim_mail.py shape). Nothing here imports sync_server: it imports this.

WHO AND WHEN ARE THE SERVER'S WORD. Each guard is handed the login from the
session token and the server's clock, and writes them over whatever the body
said: a policy's enteredBy/changedBy, a mark's by/at, a follow-up's by/at, a
claim step's by/at and the claim's closeLog. That is done by CORRECTING, as
_guard_claim does, not by refusing: a device pushing back a record it pulled
carries the server's own stamps, and refusing it would quarantine a write that
changed nothing. A stamp moves only when the thing it dates changed, so a
replay of the same write never moves it.

Each guard mutates `data` for its stamps and returns a refusal or None. The
refusals are contract §2.2's sentences, word for word: the frontend shows them
to the person whose write was refused, and the tests match them.

The guards judge the payload AS SENT. sync_server merges the stored copy in
afterwards (_merge_stale_fields), carrying a field the body left out -- except
the _MERGE_REFUSE ones, which stay as sent. So "did this field change" is asked
of a present field, or of a _MERGE_REFUSE field whose absence will stand.
"""
import datetime
import re
import urllib.parse

import claim_mail
import v2_perms

STORES = ("policies", "claimnotes")
# Two people saving one term for one bus write one id (contract §5.3). These are the fields typed from the paper that
# the two can disagree on, so the write that lost the race is refused as stale rather than merged behind somebody.
MERGE_REFUSE_POLICIES = ("number", "start", "premium", "idv", "cover")
# Set aside when push judges a retry byte-identical: the device never saw them, so their absence is not a change.
REPLAY_STAMPED = {"policies": ("numberKey", "enteredBy", "enteredAt", "changedBy", "changedAt", "by", "at"),
                  "claimnotes": ("by", "at")}
CLAIM_REPLAY_EXTRA = ("closeLog", "suggestLog")
OFF_REASONS = ("sold", "scrapped", "duplicate", "notours", "other")
COVERS = ("comp", "tp")
RUPEES_MAX = 100_000_000

NUMBER_MAX = 60
MARK_TEXT_MAX = 120
NOTE_MAX = 500
WHY_MAX = 300
STEPS = ("survey", "estimate", "approved", "paid")
CLOSE_HOWS = ("settled", "rejected", "withdrawn", "notclaimed")
_POLICY_CHANGES = ("number", "start", "expiry", "premium", "idv", "cover")

_BAD_ID = "a policy record must be po-<bus>-<expiry>, off-<bus> or hand-<bus>"
_STEPS_LATER = "a claim's steps are written once the insurer has been told"
_SAY_WHY = "say why"
# Who may do these is v2_perms' to say (insurance-tracker-owner-answers.md §6).
ONLY_OWNER_MARKS = "only the owner can mark a claim not claimed; suggest it instead"
ONLY_OWNER_REOPENS = "only the owner can reopen a claim marked not claimed"
_WHO_SUGGESTS = "only the owner or the supervisor can suggest not claiming"

# [0-9], not \d: \d also matches other scripts' digits, which int() then reads. Matched with fullmatch, because `$`
# also matches before a trailing newline (claim_mail's review finding 5).
_DAY = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}")
# The names /upload gives a policy's document: uuid4().hex and the type it read from the bytes (_UPLOAD_NAME in
# sync_server.py). A picture as well as a PDF: the owner's answer 3 put both on the policy record.
_UPLOAD_DOC = re.compile(r"[0-9a-f]{32}\.(?:jpg|png|pdf)")
_NOTE_ID = re.compile(r"cn-[A-Za-z0-9_-]{6,64}")
_PHONE = re.compile(r"[0-9 +-]{0,15}")


# ------------------------------------------------------------------ small rules

def is_day(v):
    """'YYYY-MM-DD' and a real calendar day: 2026-02-30 is not one."""
    if not isinstance(v, str) or not _DAY.fullmatch(v):
        return False
    try:
        datetime.date(int(v[:4]), int(v[5:7]), int(v[8:]))
    except ValueError:
        return False
    return True


def is_rupees(v):
    """Whole rupees, 0..RUPEES_MAX. A bool is an int in Python, and True would otherwise be one rupee."""
    return isinstance(v, int) and not isinstance(v, bool) and 0 <= v <= RUPEES_MAX


def _fits(v, lo, hi):
    """Text whose trimmed length is lo..hi. The text is kept as sent: a follow-up is never rewritten, and a retry of
    one has to stay byte-identical to what landed."""
    return isinstance(v, str) and lo <= len(v.strip()) <= hi


def _last_segment(url):
    try:
        path = urllib.parse.urlsplit(url).path
    except ValueError:
        path = url
    return path.rsplit("/", 1)[-1]


def _carry(data, src, fields):
    """Put the stored stamps back: the stored value where there is one, else nothing."""
    for f in fields:
        if f in src:
            data[f] = src[f]
        else:
            data.pop(f, None)


def _stamp(data, fields, actor, now_ms):
    data[fields[0]], data[fields[1]] = actor["id"], now_ms


def _live(rec):
    return rec if isinstance(rec, dict) and rec and not rec.get("_deleted") else None


# ------------------------------------------------------------------ policies

def _policy_kind(rid):
    for prefix, kind in (("po-", "policy"), ("off-", "off"), ("hand-", "hand")):
        if isinstance(rid, str) and rid.startswith(prefix):
            return kind
    return None


def _term_of(rid, bus):
    """Is this the id of a policy term on this bus, po-<busId>-<expiry>? A bus id may hold hyphens; the expiry is
    the last ten characters and must be a real day, so the split is never ambiguous."""
    head = "po-" + bus + "-"
    return isinstance(rid, str) and rid.startswith(head) and is_day(rid[len(head):])


def _doc_ok(v):
    # The field is still called `pdf`; it holds the one document, picture or PDF (insurance-tracker-owner-answers.md §3).
    # A LIST of one, so v2/sync.js JOINED can keep a waiting document's bytes off the wire (contract §4.1.1). Never a
    # data: URL: the bytes belong in /upload, not in a record every manager's device pulls.
    if v is None or v == []:
        return True
    if not isinstance(v, list) or len(v) != 1 or not isinstance(v[0], str):
        return False
    url = v[0].strip()
    return not url.lower().startswith("data:") and bool(_UPLOAD_DOC.fullmatch(_last_segment(url)))


def _policy_changed(data, base):
    if any(data.get(f) != base.get(f) for f in _POLICY_CHANGES):
        return True
    # A body that leaves pdf out keeps the stored one (the merge carries it), so only a pdf it sends can change it.
    return "pdf" in data and (data.get("pdf") or []) != (base.get("pdf") or [])


def guard_policy(rid, data, actor, old, read, now_ms):
    """`policies`: a policy term, or one of the two per-bus marks (contract §6.1)."""
    kind = _policy_kind(rid)
    bus = data.get("busId")
    if kind is None or data.get("kind") != kind or not isinstance(bus, str) or not bus.strip():
        return _BAD_ID
    deleting = bool(data.get("_deleted"))

    if kind != "policy":
        if rid != kind + "-" + bus:
            return _BAD_ID
        if deleting:
            return "a mark is cleared, not deleted"
        return _guard_mark(kind, data, actor, old, now_ms)

    if deleting:
        # The only delete is the tombstone a correction leaves when it moves the expiry (§4.1.3). It carries no expiry
        # of its own, so its id is judged by its shape.
        if not _term_of(rid, bus):
            return _BAD_ID
        to = data.get("correctedTo")
        if not _term_of(to, bus) or to == rid:
            return "a policy is history: it is not deleted, only corrected"
        # ...and only to a term that is there. A well-formed id is not enough: a tombstone pointing at nothing erased the
        # policy it retired, number, premium and PDF, with no replacement to read them from (v2 stage-5 review F2). The
        # replacement is read as every other record is, so a deleted one is nothing; sync_server's reader also sees the
        # terms of the same push, since a device may send the tombstone before the term it names.
        target = _live(read("policies", to))
        if target is None or target.get("kind") != "policy" or target.get("busId") != bus:
            return "a policy is history: it is corrected to a term that is on this bus, not to one that is not"
        return None

    expiry = data.get("expiry")
    if not isinstance(expiry, str) or rid != "po-" + bus + "-" + expiry:
        return _BAD_ID
    number = data.get("number")
    if not isinstance(number, str) or not number.strip():
        return "a policy must have its number"
    if len(number.strip()) > NUMBER_MAX:
        return "a policy number is at most %d characters" % NUMBER_MAX
    if not is_day(expiry):
        return "a policy must have the date it runs out, as YYYY-MM-DD"
    start = data.get("start")
    if start is not None and not is_day(start):
        return "a policy's start must be a date, as YYYY-MM-DD"
    if start is not None and start > expiry:
        return "a policy cannot start after it runs out"
    for f in ("premium", "idv"):
        if data.get(f) is not None and not is_rupees(data[f]):
            return "premium and IDV are whole rupees"
    if data.get("cover") is not None and data["cover"] not in COVERS:
        return "cover is comp, tp or not known"
    if not _doc_ok(data.get("pdf")):
        return "a policy holds at most one document, and only as this server's upload"
    for f in ("renews", "correctedFrom"):
        v = data.get(f)
        if v is not None and not (isinstance(v, str) and v.startswith("po-")):
            return _BAD_ID

    data["numberKey"] = claim_mail.norm_policy(number)
    # What this write is measured against: the stored copy, or -- for a correction that moved the expiry, which is
    # a new id with nothing stored -- the term it corrects. A correction is the same policy entered by the same
    # person, so it keeps their enteredBy; and it changed the expiry, so it is a change by whoever corrected it.
    base = _live(old)
    if base is None and data.get("correctedFrom"):
        base = _live(read("policies", data["correctedFrom"]))
        # A correction that moved the last day is a record of its own, made from the phone's copy of the old term: what
        # somebody else has typed on that one since would go with it. Nothing here says it was taken off.
        for f in ("premium", "idv", "cover"):
            if base and data.get(f) is None and base.get(f) is not None:
                data[f] = base[f]
    # The document that is here stays until another is: no page takes one off, and a phone sends a new one's record
    # before the file, so the old one was gone meanwhile, and for good where the new file was refused.
    if base and base.get("pdf") and not data.get("pdf"):
        data["pdf"] = base["pdf"]
    if base and base.get("enteredBy"):
        _carry(data, base, ("enteredBy", "enteredAt"))
    else:
        _stamp(data, ("enteredBy", "enteredAt"), actor, now_ms)
    if base and _policy_changed(data, base):
        _stamp(data, ("changedBy", "changedAt"), actor, now_ms)
    else:
        # Absent until a change after the first write (§4.1.1), so a first write carries none, forged or not.
        _carry(data, base or {}, ("changedBy", "changedAt"))
    return None


def _guard_mark(kind, data, actor, old, now_ms):
    on = data.get("on")
    if not isinstance(on, bool):
        return "a mark is on or off"
    if kind == "off":
        # "Back on the road" keeps the reason as written ("it was marked sold by X"), so only a mark being put on
        # has to give one.
        if on:
            reason = data.get("reason")
            if reason not in OFF_REASONS:
                return "say why the bus is not on the road"
            if reason == "other":
                why = data.get("otherWhy")
                if not isinstance(why, str) or not why.strip():
                    return "say why the bus is not on the road"
                if len(why.strip()) > MARK_TEXT_MAX:
                    return "the reason is at most %d characters" % MARK_TEXT_MAX
        fields = ("on", "reason", "otherWhy")
    else:
        note = data.get("note")
        if note is not None and not _fits(note, 0, MARK_TEXT_MAX):
            return "the reason is at most %d characters" % MARK_TEXT_MAX
        fields = ("on", "note")
    # A field the body leaves out is carried by the merge, so it is no change. Two people marking one bus write one
    # record; the second, saying the same thing, must not take the first one's name off it.
    stored = _live(old)
    if stored is None or any(f in data and data[f] != stored.get(f) for f in fields):
        _stamp(data, ("by", "at"), actor, now_ms)
    else:
        _carry(data, stored, ("by", "at"))
    return None


# ------------------------------------------------------------------ the office's part of a bus and of the garage row

_PART_BUS = "the office may change only the Insurance paper of a bus that is in the list"
_PART_GARAGE = "the office may change only which insurer a policy is with"


# What the insurance part of a record was when it was sent: redact_for puts it on the office's copies, and it comes back
# with the office's write. `updatedAt`, the signal every other store has, is the whole row's: an odometer typed since
# would refuse a renewal, and an old copy saved today would undo one.
SEEN = "_insuranceSeen"
STALE = "stale"


def _links_of(garage):
    """Which insurer each policy is with, of the stored garage row. A value that is no such list reads as none: raised
    here, one bad row kept every record from the office."""
    links = garage.get("policyInsurer")
    return dict(links) if isinstance(links, dict) else {}


def part_seen(store, data):
    """{policy number: expiry} of a bus's Insurance papers, or the garage row's links. None: the row has no such part."""
    if store == "meta":
        return _links_of(data) if data.get("key") == "garage" else None
    out = {}
    for d in data.get("docs") if isinstance(data.get("docs"), list) else []:
        if v2_perms.is_insurance_paper(d) and not d.get("removedAt"):
            out.setdefault(claim_mail.norm_policy(d.get("number")), d.get("expiry"))
    return out


def part_write(store, rid, data, stored, actor, now_ms, newer):
    """(the record to store, refusal) for a login that may write only the insurance part of it
    (v2_perms.may_write_insurance_part; insurance-tracker-owner-answers.md §2).

    Built from the STORED record, with nothing taken from the body but that part. So what else the body says
    cannot matter: a forged field, a field the office is never sent, or the mark of a copy with fields missing.

    Of that part, only what this person changed is taken: what the body says as the copy was sent (SEEN) is not a
    change, and the stored value stands. Changed here and by somebody else since is STALE. A copy a device got before
    copies carried SEEN cannot say, and is judged as every other store is: `newer`, its stamp against the row's."""
    if store == "meta" and rid != "garage":
        return None, "role may not write this store"
    if _live(stored) is None or data.get("_deleted"):
        return None, _PART_BUS if store == "buses" else _PART_GARAGE
    seen = data.get(SEEN) if isinstance(data.get(SEEN), dict) else None
    if store == "buses":
        docs, why = _papers_from(data.get("docs"), seen, stored.get("docs"), newer, actor, now_ms)
        return (None, why) if why else (dict(stored, docs=docs), None)
    if "policyInsurer" not in data:
        return dict(stored), None
    links, had = data["policyInsurer"], _links_of(stored)
    why = claim_mail.policy_links_problem(links)
    if why:
        return None, why
    mine = {k: v for k, v in links.items() if v != had.get(k) and (seen is None or v != seen.get(k))}
    known = {i["id"] for i in claim_mail.insurers_of(stored)}
    if any(v is not None and v not in known for v in mine.values()):
        # A new insurer is a name and an address claims are mailed to: the garage's settings, not a policy.
        return None, "that insurer is not in the list; the owner or the supervisor adds one"
    if any((not newer and k in had) if seen is None else seen.get(k) != had.get(k) for k in mine):
        return None, STALE
    return dict(stored, policyInsurer=dict(had, **mine)), None


def _paper_ver(paper):
    v = paper.get("ver")
    return v if isinstance(v, int) and not isinstance(v, bool) and v > 0 else 0


def _papers_from(sent, seen, stored, newer, actor, now_ms):
    """(a bus's papers, refusal): the stored list with the number and expiry of the Insurance papers in `sent`.

    A number changed on a correction is two papers in what the device sends, the old one marked removed and a new
    one (round 9). So a removal is taken when the same write brings a paper in, and on its own it is not: taking
    the insurance off a bus was not given to the office. Who removed it, and when, are the server's to say."""
    docs = [dict(d) if isinstance(d, dict) else d for d in (stored if isinstance(stored, list) else [])]
    mine = [d for d in docs if v2_perms.is_insurance_paper(d)]

    def key(d):
        return claim_mail.norm_policy(d.get("number"))

    removed, brought, moved_on = [], False, False
    for d in sent if isinstance(sent, list) else []:
        if not v2_perms.is_insurance_paper(d):
            continue
        k = key(d)
        same = [m for m in mine if key(m) == k]
        # Several share a number where none has one, as papers from before numbers were kept: the one of this day is meant.
        here = [m for m in same if not m.get("removedAt")]
        live = next((m for m in here if m.get("expiry") == d.get("expiry")), here[0] if here else None)
        if d.get("removedAt"):
            if seen is not None and k not in seen:
                continue                 # removed in the copy already
            if live is not None and live.get("expiry") == (d.get("expiry") if seen is None or len(here) > 1 else seen[k]):
                removed.append(live)
            elif seen is not None:
                moved_on = True          # the paper this number corrects was itself changed since
            continue
        if live is not None and live.get("expiry") == d.get("expiry"):
            continue                     # as stored
        if not k:
            continue                     # a paper from before numbers were kept, as an older copy of the bus has it
        if seen is not None and k in seen and seen[k] == d.get("expiry"):
            continue                     # as the copy was sent: whatever happened to it since stands
        if not _fits(d["number"], 1, NUMBER_MAX) or claim_mail.day_ms(d.get("expiry")) is None:
            return None, "a paper must have its number and the date it runs out"
        if seen is None:
            if live is None and same and _paper_ver(d) <= _paper_ver(same[0]):
                continue                 # this device has not seen that it was removed
            if live is not None and not newer:
                return None, STALE
        elif seen.get(k) != (live.get("expiry") if live is not None else None):
            return None, STALE
        paper = live or (same[0] if same else None)
        if paper is None:
            paper = {"type": "Insurance", "number": d["number"].strip()}
            docs.append(paper)
            mine.append(paper)
            brought = True
        elif live is None:
            paper.pop("removedAt")
            paper.pop("removedBy", None)
            paper["ver"] = max(_paper_ver(d), _paper_ver(paper) + 1)
            brought = True
        paper["expiry"] = d["expiry"]
    if brought and moved_on:
        return None, STALE
    for m in removed if brought else []:
        m.update(ver=_paper_ver(m) + 1, removedAt=now_ms, removedBy=actor["id"])
    return docs, None


def left_behind(data, bus):
    """Whether this is the policy of a change that `bus` was refused (STALE, above): one the office corrects or renews,
    of a paper that somebody has moved meanwhile.

    The save is one and comes as two records, the policy often in a later push, once its document is up. Taken by itself
    it stood beside the right one, a second policy that is on no bus (25 Dec 2026). The bus tells: its paper of this
    number stands at a day that is neither the policy's nor the one the change was made from, which is in the name of the
    record that is corrected or renewed. Where the number was corrected too there is no such paper, and it is the paper
    it was that has moved. (A renewal under a number of its own is a paper more, whatever became of the old one.)"""
    src = data.get("correctedFrom") or data.get("renews")
    if data.get("kind") != "policy" or not _live(bus) or not _term_of(src, str(data.get("busId"))):
        return False
    days = {}
    for d in bus.get("docs") if isinstance(bus.get("docs"), list) else []:
        if v2_perms.is_insurance_paper(d) and not d.get("removedAt"):
            ends = claim_mail.day_ms(d.get("expiry"))
            days.setdefault(claim_mail.norm_policy(d.get("number")), set()).add(None if ends is None else claim_mail.iso_day(ends))
    here = days.get(claim_mail.norm_policy(data.get("number")))
    if here is None and data.get("correctedFrom"):
        here = set().union(*days.values())
    return here is not None and not here & {data.get("expiry"), src[-10:]}


# ------------------------------------------------------------------ claimnotes

def guard_claimnote(rid, data, actor, old, read, now_ms):
    """`claimnotes`: a follow-up on a claim, append-only (contract §6.2).

    A stored copy is never written again. The device's retry of a note that landed is caught before this, by push's
    byte-identical replay rule with by/at set aside, so anything that reaches here with a stored copy is an edit."""
    if old:
        if data.get("_deleted"):
            return "a follow-up cannot be deleted"
        return "a follow-up cannot be changed once written"
    if data.get("_deleted"):
        return "a follow-up cannot be deleted"
    inc = data.get("incidentId")
    if (not isinstance(rid, str) or not _NOTE_ID.fullmatch(rid) or not isinstance(inc, str) or not inc.strip()
            or data.get("claimId") != "cl-" + inc):
        return "a follow-up must be cn-<id> on a claim"
    if rid.startswith("cn-old-"):
        return "that follow-up id is kept for the import"
    claim = _live(read("claims", data["claimId"]))
    if claim is None or not (claim.get("sentAt") or claim.get("toldOtherWayAt")):
        return "a follow-up goes on a claim the insurer has been told about"
    if not _fits(data.get("text"), 1, NOTE_MAX):
        return "a follow-up must say what happened, in at most %d characters" % NOTE_MAX
    look = data.get("lookAgain")
    if look is not None and not is_day(look):
        return "look again on must be a date, as YYYY-MM-DD"
    # Where a note came from and what it complains of are the import's to write, never a device's.
    data.pop("from", None)
    data.pop("grievance", None)
    _stamp(data, ("by", "at"), actor, now_ms)
    return None


# ------------------------------------------------------------------ claims

def _own(step):
    """A step's own fields: what a person wrote, without the server's by/at."""
    if isinstance(step, dict):
        return {k: v for k, v in step.items() if k not in ("by", "at")}
    return step


def _step_problem(step, s):
    """`<step>: <what is wrong>` for a step written on a told claim (contract §4.3), or None."""
    if not isinstance(s, dict):
        return step + ": this is not a step"
    if step == "survey":
        name, phone, date = s.get("name"), s.get("phone"), s.get("date")
        if name is not None and not _fits(name, 0, 80):
            return "survey: the name is at most 80 characters"
        if phone is not None and not (isinstance(phone, str) and _PHONE.fullmatch(phone)):
            return "survey: the phone is at most 15 digits, spaces, + or -"
        if date is not None and not is_day(date):
            return "survey: the date must be a real day, as YYYY-MM-DD"
        if not (isinstance(name, str) and name.strip()) and date is None:
            return "survey: write the surveyor's name or the date"
        return None
    if step == "paid":
        how = s.get("how")
        if how not in ("us", "cashless"):
            return "paid: say whether it was paid to us or cashless"
        if how == "us":
            if not is_rupees(s.get("amount")):
                return "paid: the amount is whole rupees"
            if s.get("ref") is not None and not _fits(s["ref"], 0, 60):
                return "paid: the reference is at most 60 characters"
        else:
            if not _fits(s.get("garage"), 1, 80):
                return "paid: say which garage, in at most 80 characters"
            if s.get("amount") is not None and not is_rupees(s["amount"]):
                return "paid: the amount is whole rupees"
        if not is_day(s.get("date")):
            return "paid: the date must be a real day, as YYYY-MM-DD"
        return None
    if not is_rupees(s.get("amount")):
        return step + ": the amount is whole rupees"
    if not is_day(s.get("date")):
        return step + ": the date must be a real day, as YYYY-MM-DD"
    if step == "approved" and s.get("note") is not None and not _fits(s["note"], 0, 200):
        return "approved: the note is at most 200 characters"
    return None


def _close_key(c):
    """A close compared by what a person wrote, never by its stamps: the same close pushed back is no transition.
    Anything that is neither a close nor null is a change, so it reaches the check that refuses it."""
    if c is None:
        return None
    return (c.get("how"), c.get("date"), c.get("why")) if isinstance(c, dict) else ("not a close", repr(c))


def is_not_claimed(close):
    return isinstance(close, dict) and close.get("how") == "notclaimed"


def _suggest_key(s):
    """A suggestion compared by its reason, never by its stamps, as _close_key."""
    if s is None:
        return None
    return (s.get("why"),) if isinstance(s, dict) else ("not a suggestion", repr(s))


def _is_old_copy(said, log, opened, key, copys_log, actor):
    """Is this close or suggestion, different from the stored one, what an old copy of the claim came with rather than
    something its sender did?

    `log` is the stored history of the field, `opened` its word for an entry that made one, `copys_log` the history the
    copy came with, which says how far that copy had got. No clock decides it.
    - With the server's own stamp: a device never writes one, so it is a copy.
    - Without: the same words by the same person, in an entry the copy does not have. Sent again after a lost answer.
    - None: the entry it took back is not the last one. A copy with no history took back what it had just written."""
    had = len(copys_log) if isinstance(copys_log, list) else 0
    if said is None:
        return len(log) > max(had, 1)
    if not isinstance(said, dict):
        return False
    same = [(i, e) for i, e in enumerate(log) if e.get("what") == opened and key(e) == key(said)]
    return any((said.get("at") is not None and e.get("at") == said["at"]) or (i >= had and e.get("by") == actor["id"])
               for i, e in same)


def _close_problem(new, data, old, told):
    if not isinstance(new, dict):
        return "closed: this is not a step"
    how = new.get("how")
    if how not in CLOSE_HOWS:
        return "closed: settled, rejected, withdrawn or not claimed"
    if not told and how != "notclaimed":
        return _STEPS_LATER
    if told and how == "notclaimed":
        return "a claim already told cannot be marked not claimed; withdraw it"
    date, why = new.get("date"), new.get("why")
    if date is not None and not is_day(date):
        return "closed: the date must be a real day, as YYYY-MM-DD"
    if why is not None and not _fits(why, 0, WHY_MAX):
        return "closed: the reason is at most %d characters" % WHY_MAX
    if how == "settled":
        paid = data["paid"] if "paid" in data else old.get("paid")
        if not paid:
            return "write what was paid before settling"
    if how == "rejected" and date is None:
        return "closed: the date must be a real day, as YYYY-MM-DD"
    if how != "settled" and not (isinstance(why, str) and why.strip()):
        return _SAY_WHY
    return None


# `old_claims.py` judges the import's steps with the same rule a push gets, so the two cannot drift.
step_problem = _step_problem

# An old claim (incidentId old-...) has parts only the import writes (old-claims-in-app-contract.md §6.1).
OLD_CLAIM_IMPORT_ONLY = "an old claim is brought in by the owner's import, not written on a device"


def guard_claim_tracking(data, actor, old, told, now_ms):
    """A claim's tracking: its steps, its close and closeLog (contract §6.3), and the suggestion not to claim
    (insurance-tracker-owner-answers.md §6) with its suggestLog.

    Called last from _guard_claim, after the claim mail's own rules. `told` is true when the claim is sent, was told
    another way, or is told in this same write. Everything is judged before anything is written, so a refused write
    leaves `data` as it came.

    Steps on a closed claim are not frozen: a step typed offline before the close arrived lands rather than being
    quarantined, and a closed claim's facts can only grow."""
    # First, so no path below skips it. A device cannot make an old claim, and cannot write or remove its `before`
    # block: the stored one is put back (corrected, never refused, as every server-only field is), and an ordinary
    # claim has none.
    if str(data.get("incidentId") or "").startswith("old-") and (not old or old.get("_deleted")):
        return OLD_CLAIM_IMPORT_ONLY
    if old and not old.get("_deleted") and "before" in old:
        data["before"] = old["before"]
    else:
        data.pop("before", None)
    changed = []
    for step in STEPS:
        if step not in data:
            continue                     # the merge carries the stored step
        if _own(data[step]) == _own(old.get(step)):
            continue
        if not told:
            return _STEPS_LATER
        if data[step] is not None:
            why = _step_problem(step, data[step])
            if why:
                return why
        changed.append(step)

    log, suggest_log = list(old.get("closeLog") or []), list(old.get("suggestLog") or [])
    closing = "closed" in data and _close_key(data["closed"]) != _close_key(old.get("closed"))
    was = old.get("closed") if isinstance(old.get("closed"), dict) else None
    new = data.get("closed")
    # An old copy of the claim is put right, not refused: what its sender did change is something else, and it lands.
    old_close = closing and _is_old_copy(new, log, "close", _close_key, data.get("closeLog"), actor)
    if old_close:
        closing, new = False, old.get("closed")
    if closing and not v2_perms.may_mark_not_claimed(actor["role"]):
        if is_not_claimed(new):
            return ONLY_OWNER_MARKS
        if is_not_claimed(was):
            return ONLY_OWNER_REOPENS
    if closing and new is not None:
        why = _close_problem(new, data, old, told)
        if why:
            return why
        if was is not None and new.get("how") != was.get("how"):
            return "reopen the claim before closing it another way"

    # Told now on a claim closed as not claimed: the two say opposite things, and the close has to be undone first.
    if (is_not_claimed(was)
            and data.get("toldOtherWayAt") is not None and not old.get("toldOtherWayAt")):
        return "reopen the claim first"

    # Taken on any claim, a sent or closed one too: one written offline before the mail went is moot, not wrong.
    suggest = data.get("notClaimSuggest")
    suggesting = "notClaimSuggest" in data and _suggest_key(suggest) != _suggest_key(old.get("notClaimSuggest"))
    old_suggest = suggesting and _is_old_copy(suggest, suggest_log, "suggest", _suggest_key, data.get("suggestLog"), actor)
    if old_suggest:
        suggesting, suggest = False, old.get("notClaimSuggest")
    if suggesting:
        if not v2_perms.may_suggest_not_claim(actor["role"]):
            return _WHO_SUGGESTS
        if suggest is not None:
            why = suggest.get("why") if isinstance(suggest, dict) else None
            if not (isinstance(why, str) and why.strip()):
                return _SAY_WHY
            if len(why.strip()) > WHY_MAX:
                return "the reason is at most %d characters" % WHY_MAX

    for step in STEPS:
        s = data.get(step)
        if not isinstance(s, dict):
            continue
        s = data[step] = dict(s)
        if step in changed:
            _stamp(s, ("by", "at"), actor, now_ms)
        else:
            _carry(s, old.get(step) if isinstance(old.get(step), dict) else {}, ("by", "at"))

    if old_close:
        data["closed"] = new
    if old_suggest:
        data["notClaimSuggest"] = suggest
    if isinstance(suggest, dict):
        data["notClaimSuggest"] = {"why": suggest.get("why")}
        if suggesting:
            _stamp(data["notClaimSuggest"], ("by", "at"), actor, now_ms)
        else:
            _carry(data["notClaimSuggest"], old["notClaimSuggest"], ("by", "at"))

    if suggesting:
        suggest_log.append(dict({"what": "clear"} if suggest is None else {"what": "suggest", "why": suggest["why"]},
                                by=actor["id"], at=now_ms))

    # Both histories are the server's alone. A client's copy is replaced by the stored one before anything is added
    # to it, so a device can neither rewrite who closed it nor append on its own.
    if "closed" in data and isinstance(new, dict):
        new = data["closed"] = dict(new)
        if closing:
            _stamp(new, ("by", "at"), actor, now_ms)
            if was is None:
                log.append({"what": "close", "how": new.get("how"), "date": new.get("date"),
                            "why": new.get("why"), "by": actor["id"], "at": now_ms})
            # The same how with a new date or reason is the close corrected, not a second close: stamped, not logged.
        else:
            _carry(new, was or {}, ("by", "at"))
    elif closing and was is not None:
        log.append({"what": "reopen", "how": was.get("how"), "by": actor["id"], "at": now_ms})
    for field, entries in (("closeLog", log), ("suggestLog", suggest_log)):
        if entries:
            data[field] = entries
        else:
            data.pop(field, None)
    return None


# ------------------------------------------------------------------ buses

def _is_pdf(photo):
    if not isinstance(photo, str):
        return False
    s = photo.strip().lower()
    return s.startswith("data:application/pdf") or _last_segment(s).endswith(".pdf")


def paper_pdf_problem(new_docs, old_docs):
    """A PDF on a bus's Insurance paper (contract §6.4), or None.

    Every login draws the paper's photo as a picture, v1 as an <img> -- a driver's phone included -- so a PDF there is
    a broken image at a police check. A PDF goes on the policy record instead. Judged only where the photo changed,
    against the stored paper with the same (type, number) -- round 9's key -- so a paper already stored is never the
    reason a write is refused."""
    if not isinstance(new_docs, list):
        return None
    stored = [d for d in old_docs if isinstance(d, dict)] if isinstance(old_docs, list) else []
    for d in new_docs:
        kind = d.get("type") if isinstance(d, dict) else None
        if not isinstance(kind, str) or kind.strip().lower() != "insurance":
            continue
        was = next((o for o in stored if o.get("type") == d.get("type") and o.get("number") == d.get("number")), {})
        if d.get("photo") != was.get("photo") and _is_pdf(d.get("photo")):
            return "a paper's photo is a picture; a PDF goes on the policy"
    return None
