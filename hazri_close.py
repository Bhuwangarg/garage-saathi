"""When a hazri night is stored, and what the server stamps on a gate check -- hazri_rules and stdlib only.

`docs/v2/plan/crew-hazri-contract.md` §2 ("The first night"), §8 and §9 are the spec. Production has no process
running at 06:00, so a night is stored by whichever request first needs it afterwards (close_due).

NO FUNCTION READS THE CLOCK. `now` is the server's and is always handed in.

`src` is whatever holds the records (sync_server.py's adapter over SQL; an in-memory fake in the test):
    first_night() -> date or None      set_first_night(date) -> the date stored, inserted only if absent
    last_stored() -> night or None     exists(night) -> bool          write(night, record)
    crew()  logins() -> {id: role}     buses()  nightlist(night) -> record or None
    checks(night)  entries(night)
"""
import hazri_rules as R

GATE_STAMPS = ("night", "receivedAt", "board", "boardAt")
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


def stamp_gate(data, old, crew, now):
    """After the guard accepted. `startedAt` is never read: it is the phone's clock."""
    # A check from before this build stays without a night; build_night falls back to its startedAt.
    if not old:
        data["night"], data["receivedAt"] = R.night_of(now), now
    if not old or data.get("status") != old.get("status"):
        seats = R.seats_of(crew).get(str(data.get("busId")))
        data["board"] = seats or {"d1": None, "d2": None, "con": None, "over": []}
        data["boardAt"] = now


# ---- storing a night (§9) ----

def due_nights(now, first, last_stored, cap=7):
    """Ended nights still to store, oldest first. Nights are stored in order, so none is missing before the last."""
    if not first:
        return []
    night = max(first, R.add_nights(last_stored, 1)) if last_stored else first
    running, out = R.night_of(now), []
    while night < running and len(out) < cap:
        out.append(night)
        night = R.add_nights(night, 1)
    return out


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
        # one row answers it on every call but the first after 06:00
        if due < first or src.exists(due):
            memo.done = due
            return [], None
        stored, nights = [], due_nights(now, first, src.last_stored())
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
    """Read from the stored records, never from what a call to close_due returned."""
    first, last = src.first_night(), src.last_stored()
    due = R.add_nights(R.night_of(now), -1)
    behind, oldest = 0, None
    if first:
        oldest = max(first, R.add_nights(last, 1)) if last else first
        while R.add_nights(oldest, behind) <= due:
            behind += 1
    # no first night at all means close_due has never once got through
    ok = bool(first) and (behind == 0 or now - R.night_end(oldest) <= _GRACE_MS)
    return {"first": first, "last": last, "due": due, "behind": behind, "ok": ok}
