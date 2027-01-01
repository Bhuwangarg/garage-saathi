"""Closing a month of the crew hazri -- stdlib and hazri_rules only, no database, no server.

`docs/v2/plan/crew-hazri-contract.md` §3.3, §10.1 and §10.2 are the spec. The route reads the month's records, hands
them in, and writes what comes back; who may ask is the route's to decide, not this file's.
"""
import calendar

import hazri_rules


def is_month(ym):
    return isinstance(ym, str) and hazri_rules.is_day(ym + "-01")


def last_night(ym):
    return "%s-%02d" % (ym, calendar.monthrange(int(ym[:4]), int(ym[5:]))[1])


def month_nights(ym, first):
    """The month's nights the hazri was running for. Without a first night nothing has been recorded yet."""
    if not first:
        return []
    night, last, out = max(first, ym + "-01"), last_night(ym), []
    while night <= last:
        out.append(night)
        night = hazri_rules.add_nights(night, 1)
    return out


def close_month(ym, now, first, nights, entries, existing, actor):
    """-> (code, body, record or None). `body["already"]` says whether the record is one to write."""
    if not is_month(ym):
        return 400, {"error": "bad_month"}, None
    # before every other check: a month once closed stays closed, whatever arrived for it since
    if existing:
        return 200, {"ok": True, "already": True, "record": existing}, existing
    if now < hazri_rules.night_end(last_night(ym)):
        return 409, {"error": "not_ended"}, None
    covered = month_nights(ym, first)
    if not covered or not all(nights.get(d) for d in covered):
        return 409, {"error": "not_stored"}, None

    people, waiting = {}, []
    for d in covered:
        night = hazri_rules.settle(nights[d], entries.get(d) or [], None, now)
        if night["open"]:
            waiting.append({"date": d, "n": night["open"]})
        for crew_id, p in night["people"].items():
            totals = people.setdefault(crew_id, dict.fromkeys(hazri_rules.MARKS, 0))
            totals[p["mark"]] += 1
    if waiting:
        return 409, {"error": "items_open", "open": sum(w["n"] for w in waiting), "nights": waiting}, None

    record = {"id": "hm-" + ym, "month": ym, "rules": hazri_rules.RULES,
              "at": hazri_rules.night_start(covered[-1]), "closedAt": now,
              "closedBy": actor["id"], "closedByName": actor.get("name"),
              "nights": [covered[0], covered[-1]], "people": people}
    return 200, {"ok": True, "already": False, "record": record}, record


def month_ranges(ym):
    """What the month's LIKE reads match on the id: its stored nights, its entries, and its close."""
    return "hn-%s-%%" % ym, "hz-%s-%%" % ym, "hm-" + ym
