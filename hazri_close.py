"""When a hazri night is stored, and what the server stamps on a gate check -- hazri_rules and stdlib only.

`docs/v2/plan/crew-hazri-contract.md` §2 ("The first night"), §8 and §9 are the spec. Production has no process
running at 06:00, so a night is stored by whichever request first needs it afterwards (close_due).

NO FUNCTION READS THE CLOCK. `now` is the server's and is always handed in.

`src` is whatever holds the records (sync_server.py's adapter over SQL; an in-memory fake in the test):
    first_night() -> date or None      set_first_night(date) -> the date stored, inserted only if absent
    lock()  the writers' lock, held to the end of the caller's transaction; write() refuses without it
    last_stored() -> night or None     exists(night) -> bool          write(night, record)
    stored_count(first, last) -> how many nights from first to last have a record
    stored_nights(first, last) -> those nights
    crew()  logins() -> {id: role}     buses()  nightlist(night) -> record or None
    checks(night)  entries(night)
"""
import datetime
import math

import hazri_rules as R

GATE_STAMPS = ("night", "receivedAt", "board", "boardAt")
# A check that first arrives after the night its phone says it was started in has ended keeps that night when the start
# is more than TRUST_MS and less than this before receipt. Twenty hours is the window Next used to take a check as
# tonight's before the night was stamped; a phone a whole day behind is not believed.
_HELD_CHECK_MS = 20 * 3600000
_RETRY_MS = 60000
_LATE_MS = 3600000
# /health's cron runs every 2 minutes, so a night still missing after this long is not merely unasked for
_GRACE_MS = 15 * 60000


# ---- the gate check's stamps (§8) ----

def restore_gate_stamps(data, old):
    """Before the gate guard: whatever the phone sent in the four is set aside, so it is neither believed nor
    refused for it, and the office's "did you change the check" compares like with like."""
    for k in GATE_STAMPS:
        if old and k in old:
            data[k] = old[k]
        else:
            data.pop(k, None)


def night_at_receipt(started, now):
    """The night a check belongs to at its first receipt. The server's, unless the check sat on the phone: started in a
    night that has since ended, more than ten minutes and less than twenty hours before it arrived. Then it keeps that
    night, which was stored before the push applied it (contract §9), so the check can change no stored night; it only
    stops being read as the next night's check. The phone's clock can only move a check back, never ahead: a start
    more than 5 minutes ahead of the server is refused before this (the gate guard)."""
    running = R.night_of(now)
    if isinstance(started, bool) or not isinstance(started, (int, float)) or not math.isfinite(started):
        return running
    if R.TRUST_MS < now - started < _HELD_CHECK_MS and R.night_of(started) < running:
        return R.night_of(started)
    return running


def stamp_gate(data, old, crew, now):
    """After the guard accepted. The board and the receipt are the server's clock; `startedAt`, the phone's, is read
    only to keep a check that sat on the phone in its own night (night_at_receipt)."""
    # A check from before this build stays without a night; build_night falls back to its startedAt.
    if not old:
        data["night"], data["receivedAt"] = night_at_receipt(data.get("startedAt"), now), now
    if not old or data.get("status") != old.get("status"):
        seats = R.seats_of(crew).get(str(data.get("busId")))
        data["board"] = seats or {"d1": None, "d2": None, "con": None, "over": []}
        data["boardAt"] = now


# ---- storing a night (§9) ----

def due_nights(now, first, stored, cap=7):
    """Ended nights from the first night that have no stored record, oldest first. `stored`: the nights that have one.
    Not only those after the last stored: the first night may have been moved earlier than it (contract §2)."""
    if not first:
        return []
    night, running, out = first, R.night_of(now), []
    while night < running and len(out) < cap:
        if night not in stored:
            out.append(night)
        night = R.add_nights(night, 1)
    return out


def nights_between(first, last):
    """How many nights there are from `first` to `last`, both counted."""
    return max(0, (datetime.date.fromisoformat(last) - datetime.date.fromisoformat(first)).days + 1)


def _night_of_check(k):
    if k.get("night"):
        return k["night"]
    started = k.get("startedAt")
    return R.night_of(started) if isinstance(started, (int, float)) else None


def build_night(src, night, now):
    end = R.night_end(night)
    # exactly what the rules read: settle() takes anything not listed here as having come after the night
    read = [e for e in src.entries(night)
            if not e.get("_deleted") and not e.get("afterClose")
            and isinstance(e.get("receivedAt"), (int, float)) and e["receivedAt"] < end]
    record = R.propose_night({
        "night": night, "ended": True, "at": end,
        "crew": src.crew(), "logins": src.logins(), "buses": src.buses(), "list": src.nightlist(night),
        "checks": [k for k in src.checks(night) if _night_of_check(k) == night],
        "entries": read,
    })
    record.update(id="hn-" + night, storedAt=now, entries=sorted(e["id"] for e in read))
    if now - end > _LATE_MS:
        record["storedLate"] = True
    return record


class Memo:
    """Per container. A caller whose transaction rolls back after close_due returned must start a new one, or the
    nights it thinks are stored are not asked about again until the next night ends."""

    def __init__(self):
        self.done = None        # the last night known stored
        self.wait_until = 0     # ms; set by a failure


def close_due(src, now, memo):
    """(nights stored, None), or ([], the error's type name). It never raises: a night that cannot be stored must
    not cost the request that happened to ask. The caller's savepoint undoes any half-done writes."""
    try:
        if now < memo.wait_until:
            return [], None
        due = R.add_nights(R.night_of(now), -1)
        if memo.done and memo.done >= due:
            return [], None
        first = src.first_night() or src.set_first_night(R.night_of(now))
        # one count answers it on every call but the first after 06:00
        if due < first or src.stored_count(first, due) == nights_between(first, due):
            memo.done = due
            return [], None
        # The writers' lock before anything that decides what to store is read, so that it includes whatever another
        # container has just stored, and every night written takes its rev under it (contract §9, review the-data-3).
        src.lock()
        stored, nights = [], due_nights(now, first, set(src.stored_nights(first, due)))
        for night in nights:
            if not src.exists(night):
                src.write(night, build_night(src, night, now))
                stored.append(night)
        # only now: a failure part way is rolled back, so none of this call's nights may be remembered
        if nights:
            memo.done = nights[-1]
        return stored, None
    except Exception as e:
        memo.wait_until = now + _RETRY_MS
        return [], type(e).__name__


def health(src, now):
    """Read from the stored records, never from what a call to close_due returned. `behind` is every ended night from
    the first that has no stored record (contract §9), wherever it falls."""
    first, last = src.first_night(), src.last_stored()
    due = R.add_nights(R.night_of(now), -1)
    behind, oldest = 0, None
    if first and first <= due:
        behind = nights_between(first, due) - src.stored_count(first, due)
        if behind:
            have = set(src.stored_nights(first, due))
            oldest = next(n for n in (R.add_nights(first, k) for k in range(nights_between(first, due)))
                          if n not in have)
    # no first night at all means close_due has never once got through
    ok = bool(first) and (behind == 0 or now - R.night_end(oldest) <= _GRACE_MS)
    return {"first": first, "last": last, "due": due, "behind": behind, "ok": ok}
