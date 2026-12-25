"""The insurance claim mail -- stdlib only, no framework, no database.

`insurance-claim-mail-contract.md` is the spec; this file is its server half
that does not need the connection: what goes into the mail, which files go with
it, what stops it, how big it is, and the one SMTP call. `sync_server.py` reads
the records, takes the lock and writes the result; nothing here touches the
database, so every rule in it is testable without one (the `wa_client.py`
shape).

THE RENDERER IS THE POINT OF THIS FILE. The claim sheet's preview and the send
both call `build()`, and the send sends exactly what `build()` returned. The
owner's answer 7 is "what goes to the insurer is what the sender saw", and two
renderers -- one on the phone, one here -- would agree only until the first
edit to one of them.

THE MAIL CARRIES FILES, NEVER LINKS. An upload URL is the only credential on a
crew member's licence (LIVE-ISSUES 7); a link in an insurer's inbox is one
nobody can take back. So every attachment is fetched here and attached, and the
fetch is limited to this server's own storage: a URL a record happens to hold
is not a reason to make the server fetch it.

NO SECRET LEAVES THIS FILE. The password is read from the environment at the
moment of the send, handed to smtplib, and never formatted into an error, a log
line or a return value -- a mail server's refusal text is scrubbed of the user
and password before it is passed on.
"""
import base64
import binascii
import calendar
import email.generator
import io
import hashlib
import json
import os
import re
import smtplib
import socket
import ssl
import time
import urllib.error
import urllib.request
from email.message import EmailMessage
from email.utils import formatdate, make_msgid

DEFAULT_WINDOW_HOURS = 48
DEFAULT_MAX_MB = 20
MAX_DAMAGE_PHOTOS = 12        # the incident's and the claim's together (UI 2.1 part 8)
MAX_CLAIM_PHOTOS = 12
MAX_INCIDENT_PHOTOS = 6
PLACE_MAX = 200
NOTE_MAX = 2000
TOLD_REF_MAX = 120
CLAIM_NO_MAX = 60
INSURERS_MAX = 50
INSURER_NAME_MAX = 120
INSURER_CC_MAX = 5
FUTURE_SKEW_MS = 5 * 60 * 1000
SMTP_TIMEOUT_S = 30
FETCH_TIMEOUT_S = 15
TOLD_HOW = ("phone", "portal", "agent")
_IST_S = 5.5 * 3600            # dates in the mail are India dates, whatever the server's zone
_MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")

# One address, x@y.z, and nothing that could end a header or start a second one. Matched with fullmatch: `$` alone
# also matches before a trailing newline, and "a@b.example\n" is not an address (review finding 5).
_ADDRESS = re.compile(r"^[^@\s,;<>\"'()\[\]\\]+@[^@\s,;<>\"'()\[\]\\]+\.[^@\s,;<>\"'()\[\]\\.]+$")

# The fields of a claim the person types; the rest are told, claim number or sent.
DRAFT_FIELDS = ("busId", "accidentAt", "place", "note", "photos", "attach")
TOLD_FIELDS = ("toldOtherWayAt", "toldHow", "toldRef", "toldOtherWayBy")
SENT_FIELDS = ("sentAt", "sentBy", "sentByName", "sentFrom", "sentTo", "sentCc", "sentRefused",
               "sentSubject", "sentBody", "sentAttached", "sentMessageId", "sentInsurerId", "sentPolicy")


class BadValue(ValueError):
    """A value the mail cannot carry (a line break in a header, say), with the field it came from."""

    def __init__(self, field):
        ValueError.__init__(self, field)
        self.field = field


class ClaimRefusal(Exception):
    """A refusal with a code the client switches on (contract §2.3)."""

    def __init__(self, code, status, error, **extra):
        Exception.__init__(self, error)
        self.code, self.status, self.error, self.extra = code, status, error, extra

    def body(self):
        return dict({"ok": False, "code": self.code, "error": self.error}, **self.extra)


# ------------------------------------------------------------------ configuration

def config(env=None):
    """The mail settings, read when asked rather than at import.

    Read per request so a test can set them, and so nothing here holds the
    password longer than one send. `mail_set` is what /health reports."""
    env = os.environ if env is None else env
    try:
        port = int(env.get("SMTP_PORT") or 587)
    except ValueError:
        port = 587
    try:
        max_mb = float(env.get("CLAIM_MAIL_MAX_MB") or DEFAULT_MAX_MB)
    except ValueError:
        max_mb = DEFAULT_MAX_MB
    if max_mb <= 0:
        max_mb = DEFAULT_MAX_MB
    cc = [a.strip() for a in str(env.get("CLAIM_MAIL_CC") or "").split(",") if a.strip()]
    return {"host": (env.get("SMTP_HOST") or "").strip(), "port": port,
            "user": env.get("SMTP_USER") or "", "password": env.get("SMTP_PASS") or "",
            "sender": (env.get("CLAIM_MAIL_FROM") or "").strip(), "cc": cc, "maxMb": max_mb}


def mail_set(cfg):
    return bool(cfg.get("host") and cfg.get("sender"))


# ------------------------------------------------------------------ small rules

def is_address(s):
    return isinstance(s, str) and len(s) <= 254 and bool(_ADDRESS.fullmatch(s))


def norm_policy(number):
    """The key a policy number is linked under: trimmed, upper-cased, inner spaces gone.
    The contract's example is the shared test: ' ab 12 / 34 ' -> 'AB12/34'."""
    return re.sub(r"\s+", "", str(number or "")).upper()


def norm_name(name):
    return re.sub(r"\s+", "", str(name or "")).lower()


def _num(v):
    """A number, and where it stands for a time one that has a date: past the year 9999 the calendar raises."""
    return isinstance(v, (int, float)) and not isinstance(v, bool) and abs(v) < 2.5e14


def day_ms(v):
    """A paper's or a licence's date as ms: a number as it is, 'YYYY-MM-DD...' as that day at 00:00 UTC
    (v2/screens/buses.js whenMs, the same rule)."""
    if _num(v):
        return v
    if isinstance(v, str) and re.match(r"^\d{4}-\d{2}-\d{2}", v):
        try:
            return calendar.timegm(time.strptime(v[:10], "%Y-%m-%d")) * 1000
        except (ValueError, OverflowError):
            return None
    return None


def _ist(ms):
    return time.gmtime(ms / 1000.0 + _IST_S)


def fmt_date(ms):
    t = _ist(ms)
    return "%d %s %d" % (t.tm_mday, _MONTHS[t.tm_mon - 1], t.tm_year)


def fmt_time(ms):
    return time.strftime("%H:%M", _ist(ms))


def iso_day(ms):
    return time.strftime("%Y-%m-%d", _ist(ms))


def _paper_day(v):
    """A paper's expiry as an India day 'YYYY-MM-DD'. A string date is already a day and is kept as written;
    a number is the moment v1 stored (local midnight), read as an India date."""
    if isinstance(v, str) and re.match(r"^\d{4}-\d{2}-\d{2}", v):
        return v[:10]
    if _num(v):
        return iso_day(v)
    return None


def _day_words(day):
    y, m, d = (int(x) for x in day.split("-"))
    return "%d %s %d" % (d, _MONTHS[m - 1], y)


def _text(v):
    return v.strip() if isinstance(v, str) else ("" if v is None else str(v).strip())


def _one_line(s):
    return re.sub(r"[\r\n]+", " ", s)


# ------------------------------------------------------------------ the records

def incident_photos(inc):
    """The incident's damage photos, in the order `inc:<n>` counts: v1's single `photo`, then v2's
    `photos`, duplicates dropped (contract §4.2)."""
    out = []
    for p in [(inc or {}).get("photo")] + list((inc or {}).get("photos") or []):
        if isinstance(p, str) and p.strip() and p not in out:
            out.append(p)
    return out


def paper_in_force(bus):
    """The bus's Insurance paper in force: removed papers skipped, the one that runs out last
    (round 9; v2/screens/buses.js paperInForce)."""
    best = None
    for d in (bus or {}).get("docs") or []:
        if not isinstance(d, dict) or d.get("removedAt"):
            continue
        if _text(d.get("type")).lower() != "insurance":
            continue
        if best is None:
            best = d
            continue
        a, b = day_ms(d.get("expiry")), day_ms(best.get("expiry"))
        if a is not None and (b is None or a > b):
            best = d
    return best


def licence_of(driver):
    docs = (driver or {}).get("docs") or {}
    lic = docs.get("license") or docs.get("licence") if isinstance(docs, dict) else None
    return lic if isinstance(lic, dict) else {}


def insurers_of(garage):
    lst = (garage or {}).get("insurers")
    return [i for i in lst if isinstance(i, dict) and isinstance(i.get("id"), str) and i["id"]] if isinstance(lst, list) else []


def _record_of(paper, policies):
    """The policy record behind a paper: the same number, the one that runs out on the paper's own day first, else the one
    that runs out last. The off-road and in-hand marks are no policy."""
    key, day = norm_policy((paper or {}).get("number")), _paper_day((paper or {}).get("expiry"))
    best = None
    for r in policies or []:
        if not isinstance(r, dict) or r.get("kind") != "policy" or not key:
            continue
        if (_text(r.get("numberKey")) or norm_policy(r.get("number"))) != key:
            continue
        if day and r.get("expiry") == day:
            return r
        if best is None or _text(r.get("expiry")) > _text(best.get("expiry")):
            best = r
    return best


def _document_of(record, photo):
    held = (record or {}).get("pdf")
    src = held[0] if isinstance(held, list) and held else None
    return src if isinstance(src, str) and src.strip() else photo


def policy_document(paper, policies):
    """The document of the policy in force: a picture or a PDF, at this server's own upload address, or None.

    Since the owner's answer 3 of 15 Dec 2026 it is kept on the policy record (`pdf`, a list of one) and no longer on the
    bus's Insurance paper, which every login is sent. Found as Insure.stateOf finds it (v2/insure.js). `policies` is this
    bus's records. With none held there, an old photo still on the paper."""
    return _document_of(_record_of(paper, policies), (paper or {}).get("photo"))


def _day(v):
    return v if isinstance(v, str) and re.fullmatch(r"\d{4}-\d{2}-\d{2}", v) else None


def policy_on(bus, policies, day):
    """The policy an accident falls under: the one in force on its own day (`day`, "YYYY-MM-DD", or None for today's).

    The paper on the bus is the one that runs out last, and a bus renewed before the old policy ended carries the next one
    already: the app asks for the renewal 45 days ahead. An accident in those weeks would be told to the new policy's
    insurer, under a number that had not begun. ClaimRules.policyOn (v2/claimrules.js) is the same rule, with the reasons
    for each step; test_claim_terms.json holds the two together.

    None without an Insurance paper, else a paper: number, expiry, photo, and `doc`, its document. `begins` is its first day
    when that is after the accident: as far as is written here the bus had no policy on that day."""
    paper = paper_in_force(bus)
    if paper is None:
        return None
    terms = [r for r in policies or [] if isinstance(r, dict) and r.get("kind") == "policy" and not r.get("_deleted")
             and r.get("busId") == (bus or {}).get("id")]
    own, end = _record_of(paper, terms), _paper_day(paper.get("expiry"))
    out = {"number": _text(paper.get("number")), "expiry": paper.get("expiry"), "photo": paper.get("photo"), "begins": None,
           "doc": _document_of(own, paper.get("photo"))}
    # The paper wins on number and dates: a record that disagrees with it on the last day is not asked for the first.
    starts = _day(own.get("start")) if own is not None and own.get("expiry") == end else None
    if not day or (end and end < day) or (starts and starts <= day):
        return out
    papers = [{"number": _text(d.get("number")), "expiry": _paper_day(d.get("expiry")), "photo": d.get("photo")}
              for d in bus.get("docs") or [] if isinstance(d, dict) and d is not paper and not d.get("removedAt")
              and _text(d.get("type")).lower() == "insurance" and _paper_day(d.get("expiry"))]
    said, unsaid = None, None
    for r in terms + papers:
        ends, s = _day(r.get("expiry")), _day(r.get("start"))
        if r is own or not ends or ends < day or (s and s > day):
            continue
        if s:
            if said is None or ends > said["expiry"]:
                said = r
        elif unsaid is None or ends < unsaid["expiry"]:
            unsaid = r
    pick = said or (unsaid if unsaid is not None and (starts or not end or unsaid["expiry"] < end) else None)
    if pick is not None:
        photo = pick.get("photo") or next((p["photo"] for p in papers if p["photo"] and p["expiry"] == pick["expiry"]
                                           and norm_policy(p["number"]) == norm_policy(pick.get("number"))), None)
        return {"number": _text(pick.get("number")), "expiry": pick["expiry"], "photo": photo, "begins": None,
                "doc": _document_of(pick, photo)}
    if starts:
        out["begins"] = starts
    return out


def insurer_for(garage, policy_number):
    """The insurer this policy is linked to, or None. A link to an insurer no longer in the list is no link."""
    if not _text(policy_number):
        return None
    links = (garage or {}).get("policyInsurer")
    want = links.get(norm_policy(policy_number)) if isinstance(links, dict) else None
    if not want:
        return None
    for ins in insurers_of(garage):
        if ins.get("id") == want:
            return ins
    return None


def window_hours(insurer):
    h = (insurer or {}).get("hours")
    return int(h) if _num(h) and 1 <= h <= 720 else DEFAULT_WINDOW_HOURS


def draft_problem(d):
    """Why a draft (from a request or a push) is the wrong shape, or None. One rule for both."""
    if d is None:
        return None
    if not isinstance(d, dict):
        return "the draft must be an object"
    if "busId" in d and d["busId"] is not None and not isinstance(d["busId"], str):
        return "a claim's bus must be a bus id"
    if "accidentAt" in d and d["accidentAt"] is not None and not _num(d["accidentAt"]):
        return "the accident time must be a number"
    if "place" in d and d["place"] is not None:
        if not isinstance(d["place"], str):
            return "the place must be text"
        if len(d["place"]) > PLACE_MAX:
            return "the place is longer than %d characters" % PLACE_MAX
    if "note" in d and d["note"] is not None:
        if not isinstance(d["note"], str):
            return "what happened must be text"
        if len(d["note"]) > NOTE_MAX:
            return "what happened is longer than %d characters" % NOTE_MAX
    if "photos" in d and d["photos"] is not None:
        p = d["photos"]
        if not isinstance(p, list) or not all(isinstance(x, str) for x in p):
            return "a claim's photos must be a list of photos"
        if len(p) > MAX_CLAIM_PHOTOS:
            return "a claim holds at most %d photos" % MAX_CLAIM_PHOTOS
    if "attach" in d and d["attach"] is not None:
        a = d["attach"]
        if not isinstance(a, dict) or not all(isinstance(k, str) and isinstance(v, bool) for k, v in a.items()):
            return "the attachment ticks must be yes or no"
    return None


def insurers_problem(lst):
    """Why a garage's insurer list is the wrong shape, or None (contract §6.4). Pure, so the guard and the
    tests share it."""
    if not isinstance(lst, list):
        return "the insurers must be a list"
    if len(lst) > INSURERS_MAX:
        return "at most %d insurers" % INSURERS_MAX
    seen = set()
    for ins in lst:
        if not isinstance(ins, dict) or not isinstance(ins.get("id"), str) or not ins["id"].strip():
            return "every insurer needs an id"
        name = ins.get("name")
        if not isinstance(name, str) or not name.strip():
            return "write the insurer's name"
        if len(name) > INSURER_NAME_MAX:
            return "an insurer's name is at most %d characters" % INSURER_NAME_MAX
        key = norm_name(name)
        if key in seen:
            return "an insurer with this name is already in the list: %s" % name.strip()
        seen.add(key)
        email = ins.get("email", "")
        if email is None:
            email = ""
        if not isinstance(email, str) or (email.strip() and not is_address(email.strip())):
            return "this does not look like one email address: %s" % _one_line(str(email))[:120]
        cc = ins.get("cc", [])
        if cc is None:
            cc = []
        if not isinstance(cc, list) or len(cc) > INSURER_CC_MAX:
            return "an insurer has at most %d copy addresses, as a list" % INSURER_CC_MAX
        for a in cc:
            if not is_address(a):
                return "this copy address does not look right: %s" % _one_line(str(a))[:120]
        hours = ins.get("hours")
        if hours is not None and not (_num(hours) and float(hours).is_integer() and 1 <= hours <= 720):
            return "write the hours as a whole number, 1 to 720"
    return None


def policy_links_problem(links):
    if not isinstance(links, dict):
        return "the policy links must be an object"
    if len(links) > 2000:
        return "too many policy links"
    for k, v in links.items():
        if not isinstance(k, str) or len(k) > 120 or (v is not None and not isinstance(v, str)):
            return "a policy link must name one insurer"
    return None


def resolve(incident, claim, draft):
    """The claim's draft fields: the request's draft over the stored claim over the defaults (contract §4.1)."""
    incident, claim, draft = incident or {}, claim or {}, draft or {}

    def pick(k):
        if k in draft:
            return True, draft[k]
        if k in claim:
            return True, claim[k]
        return False, None

    _, bus = pick("busId")
    _, at = pick("accidentAt")
    _, place = pick("place")
    has_note, note = pick("note")
    _, photos = pick("photos")
    _, attach = pick("attach")
    return {
        "busId": (bus if isinstance(bus, str) and bus else None) or (incident.get("busId") or None),
        "accidentAt": at if _num(at) else (incident.get("at") if _num(incident.get("at")) else None),
        "place": place if isinstance(place, str) else "",
        "note": (note if isinstance(note, str) else "") if has_note else _text(incident.get("note")),
        "photos": [p for p in (photos or []) if isinstance(p, str) and p.strip()] if isinstance(photos, list) else [],
        "attach": attach if isinstance(attach, dict) else {},
    }


def attachment_list(incident, fields, document, licence):
    """Every item the claim could carry, held or not, in the mail's order, with its tick.

    Damage photos and the policy's `document` are ticked unless the person unticked them; the licence is ticked only
    if the person ticked it (the owner's answer 7). An item the app does not hold is listed, unticked,
    so the sheet can say "Not kept in the app" rather than hide it."""
    ticks = fields.get("attach") or {}
    out = []

    def add(key, name, kind, src, default):
        held = isinstance(src, str) and bool(src.strip())
        on = ticks.get(key, default) if isinstance(ticks.get(key, default), bool) else default
        out.append({"key": key, "name": name, "kind": kind, "held": held, "ticked": bool(held and on),
                    "src": src if held else None})

    n = 0
    for i, src in enumerate(incident_photos(incident)):
        n += 1
        add("inc:%d" % i, "Damage photo %d" % n, "damage", src, True)
    for i, src in enumerate(fields.get("photos") or []):
        n += 1
        add("cl:%d" % i, "Damage photo %d" % n, "damage", src, True)
    add("paper", "Insurance paper", "paper", document, True)
    add("licFront", "Driving licence, front", "licFront", (licence or {}).get("photo"), False)
    add("licBack", "Driving licence, back", "licBack", (licence or {}).get("photoBack"), False)
    return out


# ------------------------------------------------------------------ the mail itself

def render(v):
    """(subject, body): UI spec §6, line for line. `v` holds the values; a missing one is said, not dropped."""
    nr = "not recorded"
    reg = v.get("reg") or nr
    policy = v.get("policy") or nr
    biz = v.get("biz") or nr
    when = v.get("accidentAt")
    date = fmt_date(when) if _num(when) else nr
    hhmm = fmt_time(when) if _num(when) else nr
    lic = v.get("licenceNo")
    if lic:
        lic_line = "Driving licence: %s, valid to %s" % (lic, v.get("licenceExpiry") or nr)
    else:
        lic_line = "Driving licence: not on our file"
    subject = _one_line("Claim intimation: %s, accident on %s, policy %s" % (reg, date, policy))
    lines = [
        "Dear Sir or Madam,",
        "",
        "We are writing to tell you of an accident involving a vehicle insured with you.",
        "",
        "Policy number: %s" % policy,
        "Insured: %s" % biz,
        "Vehicle: %s, %s" % (reg, v.get("make") or "make not recorded"),
        "Chassis number: %s" % (v.get("chassis") or nr),
        "Engine number: %s" % (v.get("engine") or nr),
        "",
        "Date and time of the accident: %s, %s" % (date, hhmm),
        "Place: %s" % (_one_line(v.get("place") or "") or "not given"),
        "",
        "Driver: %s" % (v.get("driver") or nr),
        lic_line,
        "",
        "What happened:",
        (v.get("note") or "").strip() or "Details to follow by phone.",
        "",
        "Attached: %s" % (", ".join(v.get("attached") or []) or "nothing"),
        "",
        "Please send us the claim number, and tell us if you need any further documents.",
        "We have not attached the vehicle's RC.",
        "",
        v.get("sender") or nr,
        biz,
    ]
    return subject, "\n".join(lines) + "\n"


def digest(subject, body, to, cc, names):
    raw = json.dumps([subject, body, to or "", list(cc or []), list(names or [])], ensure_ascii=True)
    return hashlib.sha256(raw.encode("ascii")).hexdigest()[:16]


def build(incident, claim, draft, bus, driver, garage, sender, now_ms, company_cc=None, policies=None):
    """Everything the preview shows and the send sends, from the records alone. No I/O.

    Returns (preview, internal): `preview` is the §2.1 body minus the request's own fields; `internal`
    carries what the send needs and the client must not see (the attachment sources)."""
    fields = resolve(incident, claim, draft)
    bus = bus or {}
    acc_day = iso_day(fields["accidentAt"]) if _num(fields["accidentAt"]) else None
    paper = policy_on(bus, policies, acc_day) if bus else None
    policy_no = _text((paper or {}).get("number"))
    insurer = insurer_for(garage, policy_no)
    licence = licence_of(driver)
    items = attachment_list(incident, fields, (paper or {}).get("doc"), licence)
    names = [i["name"] for i in items if i["ticked"]]
    lic_exp = licence.get("expiry")
    values = {
        "reg": _text(bus.get("regNo")), "policy": policy_no,
        "biz": _text((garage or {}).get("biz") or (garage or {}).get("name")),
        "make": " ".join(x for x in (_text(bus.get("company")), _text(bus.get("model"))) if x),
        "chassis": _text(bus.get("chassis")), "engine": _text(bus.get("engine")),
        "accidentAt": fields["accidentAt"], "place": fields["place"],
        "driver": _text((driver or {}).get("name")),
        "licenceNo": _text(licence.get("number")),
        "licenceExpiry": _day_words(_paper_day(lic_exp)) if _paper_day(lic_exp) else "",
        "note": fields["note"], "attached": names, "sender": _text(sender),
    }
    subject, body = render(values)

    stoppers = []
    if not fields["busId"] or not bus:
        stoppers.append({"code": "no_bus"})
    else:
        if not paper:
            stoppers.append({"code": "no_paper", "reg": values["reg"]})
        elif not policy_no:
            stoppers.append({"code": "no_policy_number", "reg": values["reg"]})
    if not insurers_of(garage):
        stoppers.append({"code": "no_insurers"})
    elif policy_no and not insurer:
        stoppers.append({"code": "no_insurer", "policy": policy_no})
    if insurer and not is_address(_text(insurer.get("email"))):
        stoppers.append({"code": "no_address", "insurer": _text(insurer.get("name"))})
    if _num(fields["accidentAt"]) and fields["accidentAt"] > now_ms + FUTURE_SKEW_MS:
        stoppers.append({"code": "accident_in_future"})
    if sum(1 for i in items if i["kind"] == "damage") > MAX_DAMAGE_PHOTOS:
        stoppers.append({"code": "too_many_photos", "limit": MAX_DAMAGE_PHOTOS})

    warnings = []
    exp_day = _paper_day((paper or {}).get("expiry"))
    if (paper or {}).get("begins"):
        warnings.append({"code": "policy_not_begun", "start": paper["begins"], "accidentDate": acc_day})
    elif exp_day and acc_day and exp_day < acc_day:
        warnings.append({"code": "policy_expired", "expiry": exp_day, "accidentDate": acc_day})

    to = _text((insurer or {}).get("email")) or None
    cc = [a for a in ((insurer or {}).get("cc") or []) if is_address(a)]
    preview = {
        "stoppers": stoppers, "warnings": warnings,
        "insurer": ({"id": insurer.get("id"), "name": _text(insurer.get("name")), "email": to or "",
                     "cc": cc, "hours": window_hours(insurer)} if insurer else None),
        "windowHours": window_hours(insurer),
        "policy": ({"number": policy_no, "expiry": exp_day} if paper else None),
        "to": to, "cc": cc, "companyCopy": bool(company_cc),
        "subject": subject, "body": body,
        "attachments": [{k: i[k] for k in ("key", "name", "kind", "held", "ticked")} for i in items],
        "digest": digest(subject, body, to, cc, names),
    }
    internal = {"fields": fields, "items": items, "insurer": insurer, "policy": policy_no,
                "names": names, "to": to, "cc": cc}
    return preview, internal


def stopper_words(st):
    """The English sentence for a stopper, for a refusal's `error` (the client draws its own words by code)."""
    code = st.get("code")
    return {
        "no_bus": "There is no bus on this accident.",
        "no_paper": "%s has no Insurance paper." % (st.get("reg") or "The bus"),
        "no_policy_number": "The Insurance paper has no policy number.",
        "no_insurers": "No insurers are set up yet.",
        "no_insurer": "Policy %s is not linked to an insurer yet." % (st.get("policy") or ""),
        "no_address": "%s has no claim email address." % (st.get("insurer") or "The insurer"),
        "accident_in_future": "The accident time is later than now.",
        "too_many_photos": "More than %d damage photos." % MAX_DAMAGE_PHOTOS,
    }.get(code, "This claim cannot be sent yet.")


# ------------------------------------------------------------------ attachments

_MIME_EXT = {"image/jpeg": "jpg", "image/jpg": "jpg", "image/png": "png", "image/webp": "webp",
             "image/gif": "gif", "application/pdf": "pdf"}
_EXT_MIME = {"jpg": "image/jpeg", "jpeg": "image/jpeg", "png": "image/png", "pdf": "application/pdf",
             "webp": "image/webp", "gif": "image/gif"}


class NotOurs(Exception):
    pass


class FetchFailed(Exception):
    pass


def _http_get(url, timeout):
    req = urllib.request.Request(url, headers={"User-Agent": "garage-saathi-claim"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read(), (r.headers.get_content_type() if r.headers else "")


def load_attachment(src, r2_public_url="", uploads_dir="", upload_name=None, http_get=None,
                    timeout=FETCH_TIMEOUT_S):
    """(bytes, mime) for one attachment, from THIS server's storage only.

    A `data:` picture is decoded from the record (an upload that failed travels inline, UX §6). A URL
    under R2_PUBLIC_URL is fetched; an `/uploads/<name>` URL is read from this server's disk. Anything
    else raises NotOurs, so a record cannot make the server fetch an address of its choosing."""
    if not isinstance(src, str) or not src:
        raise NotOurs("empty")
    if src.startswith("data:"):
        head, sep, payload = src.partition(",")
        if not sep or ";base64" not in head:
            raise NotOurs("not a base64 data URL")
        try:
            data = base64.b64decode(payload, validate=False)
        except (binascii.Error, ValueError):
            raise NotOurs("unreadable data URL")
        mime = head[5:].split(";")[0].strip().lower()
        # The media type is the record's word, not ours: anything but one plain type/subtype is not passed on.
        return data, mime if _MIME_TOKEN.fullmatch(mime) else "application/octet-stream"
    base = (r2_public_url or "").rstrip("/")
    if base and src.startswith(base + "/") and ".." not in src[len(base):]:
        try:
            data, mime = (http_get or _http_get)(src, timeout)
        except (urllib.error.URLError, socket.timeout, TimeoutError, OSError, ValueError) as e:
            raise FetchFailed(type(e).__name__)
        return data, mime or _EXT_MIME.get(src.rsplit(".", 1)[-1].lower(), "application/octet-stream")
    m = re.match(r"^(?:https?://[^/?#]+)?/uploads/([^/?#]+)$", src)
    if m and uploads_dir and (upload_name is None or upload_name.match(m.group(1))):
        path = os.path.join(uploads_dir, m.group(1))
        if not os.path.isfile(path):
            raise FetchFailed("missing on disk")
        with open(path, "rb") as f:
            data = f.read()
        return data, _EXT_MIME.get(m.group(1).rsplit(".", 1)[-1].lower(), "application/octet-stream")
    raise NotOurs("not this server's storage")


_MIME_TOKEN = re.compile(r"[a-z0-9][a-z0-9.+-]{0,63}/[a-z0-9][a-z0-9.+-]{0,63}")


def mailed_size(n):
    """Bytes an attachment takes in the mail: base64, 4 for every 3."""
    return 4 * ((n + 2) // 3)


def over_limit(files, max_mb):
    """The items that will not fit, taken in order: an item that would take the total past the limit is
    named and the next one is still tried. [] when everything fits."""
    limit = int(max_mb * 1024 * 1024)
    total, over = 0, []
    for f in files:
        size = mailed_size(len(f["data"]))
        if total + size > limit:
            over.append({"key": f["key"], "name": f["name"], "mb": round(size / 1048576.0, 1)})
        else:
            total += size
    return over


def file_name(name, mime):
    stem = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
    return "%s.%s" % (stem, _MIME_EXT.get(mime, "bin"))


# ------------------------------------------------------------------ SMTP

def make_message(cfg, to, cc, subject, body, files):
    """The mail. Raises BadValue naming the field when a value cannot go in a header (the email library refuses
    a line break), so the send is a 400 that says which, never a crash (review finding 5)."""
    msg = EmailMessage()

    def put(field, fn):
        try:
            fn()
        except ValueError:
            raise BadValue(field)
    put("sender", lambda: msg.__setitem__("From", cfg["sender"]))
    put("insurer email", lambda: msg.__setitem__("To", to))
    if cc:
        put("copy addresses", lambda: msg.__setitem__("Cc", ", ".join(cc)))
    put("subject", lambda: msg.__setitem__("Subject", _one_line(subject)))
    msg["Date"] = formatdate(localtime=False)
    domain = cfg["sender"].rsplit("@", 1)[-1] if "@" in cfg["sender"] else None
    put("sender", lambda: msg.__setitem__("Message-ID", make_msgid(domain=domain)))
    put("note", lambda: msg.set_content(body))
    for f in files:
        mime = f.get("mime") or "application/octet-stream"
        if not _MIME_TOKEN.fullmatch(mime):
            mime = "application/octet-stream"
        main, _, sub = mime.partition("/")
        put(f["name"], lambda: msg.add_attachment(f["data"], maintype=main or "application",
                                                  subtype=sub or "octet-stream", filename=file_name(f["name"], mime)))
    return msg


def _scrub(text, cfg):
    for secret in (cfg.get("password"), cfg.get("user")):
        if secret:
            text = text.replace(secret, "***")
    return text[:200]


def _reply(e, cfg):
    code = getattr(e, "smtp_code", None)
    raw = getattr(e, "smtp_error", b"")
    words = raw.decode("utf-8", "replace") if isinstance(raw, bytes) else str(raw or "")
    return _scrub(("%s %s" % (code, words)).strip() if code else (words or type(e).__name__), cfg)


def _too_big(e):
    words = getattr(e, "smtp_error", b"")
    words = words.decode("utf-8", "replace") if isinstance(words, bytes) else str(words)
    return getattr(e, "smtp_code", None) == 552 or "size" in words.lower() or "too large" in words.lower()


def tls_context():
    """The TLS settings for the mail server: the default context, so its certificate and its host name are both
    checked. A function and not a constant so the test can point it at its own throwaway certificate authority;
    the test's context checks just as hard."""
    return ssl.create_default_context()


def _flat(msg, international):
    """The message as smtplib's send_message would put it on the wire."""
    out = io.BytesIO()
    policy = msg.policy.clone(utf8=True) if international else msg.policy
    # Headers fold at RFC 5322's 998, not the default 78: at 78 a subject a little over 69 characters is folded
    # BEFORE its first word ("Subject:" CRLF " Claim ..."), and newer Pythons and some mail clients read that
    # back with a leading space, so the insurer's subject is not the one the person saw.
    policy = policy.clone(linesep="\r\n", max_line_length=998)
    email.generator.BytesGenerator(out, False, policy=policy).flatten(msg, linesep="\r\n")
    return out.getvalue()


def _envelope(s, sender, to, recipients, msg):
    """MAIL, then RCPT for the insurer FIRST, then the copies, then DATA -- smtplib's sendmail, in an order of our
    own. If the insurer's address is refused the envelope is reset at once: no copy address is given and no DATA
    is sent, so nobody gets a claim the insurer did not (review finding 4). Returns the copies refused."""
    international = any(not a.isascii() for a in [sender] + list(recipients))
    flat = _flat(msg, international)
    s.ehlo_or_helo_if_needed()
    opts = []
    if s.does_esmtp:
        if s.has_extn("size"):
            opts.append("size=%d" % len(flat))
        if international:
            if not s.has_extn("smtputf8"):
                raise smtplib.SMTPSenderRefused(553, b"the mail server does not take international addresses", sender)
            opts += ["SMTPUTF8", "BODY=8BITMIME"]
    code, resp = s.mail(sender, opts)
    if code != 250:
        s.rset()
        raise smtplib.SMTPSenderRefused(code, resp, sender)
    code, resp = s.rcpt(to)
    if code not in (250, 251):
        s.rset()
        raise ClaimRefusal("smtp_address", 502, "The mail server would not take the address %s." % to, address=to)
    refused = {}
    for a in recipients:
        if a == to:
            continue
        code, resp = s.rcpt(a)
        if code not in (250, 251):
            refused[a] = (code, resp)
    code, resp = s.data(flat)
    if code != 250:
        s.rset()
        raise smtplib.SMTPDataError(code, resp)
    return refused


def send(cfg, msg, to, recipients, smtp_module=None):
    """Hand the message to the mail server. Returns the copy addresses it refused while accepting the mail
    (a dict, usually empty); raises ClaimRefusal for every way it was not accepted.

    NOTHING GOES OVER AN OPEN CONNECTION. Port 465 is TLS from the first byte (SMTP_SSL); any other port must
    offer STARTTLS and is upgraded before anything else is said. A server that does not offer it -- a wrong
    host, or somebody on the path who struck the line out of its reply (the STARTTLS downgrade) -- is refused
    with `smtp_no_tls` before the login, so the app password and the claim never cross a plain socket. A
    certificate that does not check out is the same refusal.

    Order matters below: every smtplib exception is an OSError, so the specific ones are caught first and a
    bare OSError (refused connection, unknown host, timeout) last."""
    unreachable = ClaimRefusal("smtp_unreachable", 504, "The mail server could not be reached.")
    smtp_module = smtp_module or smtplib
    try:
        if cfg["port"] == 465:
            s = smtp_module.SMTP_SSL(cfg["host"], cfg["port"], timeout=SMTP_TIMEOUT_S, context=tls_context())
        else:
            s = smtp_module.SMTP(cfg["host"], cfg["port"], timeout=SMTP_TIMEOUT_S)
        try:
            if cfg["port"] != 465:
                s.ehlo()
                if not s.has_extn("starttls"):
                    raise ClaimRefusal("smtp_no_tls", 502,
                                       "The mail server does not offer encryption, so nothing was sent to it.")
                s.starttls(context=tls_context())
                s.ehlo()
            if cfg.get("user"):
                s.login(cfg["user"], cfg.get("password") or "")
            refused = _envelope(s, cfg["sender"], to, recipients, msg)
        finally:
            try:
                s.quit()
            except Exception:
                try:
                    s.close()
                except Exception:
                    pass
    except smtplib.SMTPAuthenticationError:
        raise ClaimRefusal("smtp_auth", 502, "The mail server refused the password.")
    except (smtplib.SMTPSenderRefused, smtplib.SMTPDataError) as e:
        if _too_big(e):
            raise ClaimRefusal("smtp_too_large", 502, "The attachments are too large for the mail server.")
        raise ClaimRefusal("smtp_other", 502, "The mail server refused the mail: %s" % _reply(e, cfg))
    except (smtplib.SMTPConnectError, smtplib.SMTPServerDisconnected):
        raise unreachable
    except smtplib.SMTPNotSupportedError:
        raise ClaimRefusal("smtp_other", 502, "The mail server does not offer a login.")
    except smtplib.SMTPException as e:
        raise ClaimRefusal("smtp_other", 502, "The mail server refused the mail: %s" % _reply(e, cfg))
    except ssl.SSLCertVerificationError:
        raise ClaimRefusal("smtp_no_tls", 502,
                           "The mail server's certificate could not be checked, so nothing was sent to it.")
    except ValueError:
        # After the certificate error, which is a ValueError too. smtplib refuses a line break in a command;
        # is_address should have stopped it first.
        raise ClaimRefusal("bad_request", 400, "An address cannot be sent as it is.", field="address")
    except (socket.timeout, TimeoutError, ssl.SSLError, OSError):
        raise unreachable
    return refused
