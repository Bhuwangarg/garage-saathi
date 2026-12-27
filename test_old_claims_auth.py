#!/usr/bin/env python3
"""Old claims, auth and the read boundary (old-claims-in-app-contract.md §1, §3, §6.1 rules 1-2, §6.2).

  * Only the owner imports old claims, and an importer must be a drafter.
  * The read boundary did not move: the roles that never saw a claim or a follow-up still do not.
  * A device cannot make an old claim, write or remove its `before` block, or write a note's from/grievance,
    or take a cn-old- id.

Every fixture is made up. Broken on purpose: the `before` correction (byte-equal check) and OLD_CLAIM_IMPORTERS
with office added (importer check) each go red.

    /usr/bin/python3 test_old_claims_auth.py
"""
import json
import os
import sys
import tempfile

os.environ["DB_PATH"] = tempfile.mktemp(suffix=".db")
os.environ.pop("ENABLE_DEMO_SEED", None)
for k in ("DATABASE_URL", "TURSO_URL", "TURSO_DATABASE_URL"):
    os.environ.pop(k, None)
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import sync_server as S  # noqa: E402
import v2_perms as P  # noqa: E402
import insurance_rules as R  # noqa: E402

fails = []
OWNER = {"id": "u-own", "role": "owner"}
SUP = {"id": "u-sup", "role": "supervisor"}
OTHERS = ["crewmanager", "office", "store", "mechanic", "driver", "conductor"]
SENTENCE = "an old claim is brought in by the owner's import, not written on a device"
NOTE_SENTENCE = "that follow-up id is kept for the import"


def check(name, cond):
    print(("  ok  " if cond else " FAIL ") + name)
    if not cond:
        fails.append(name)


_last = [0]


def push(actor, store, rid, data):
    _last[0] = max(S.now_ms(), _last[0] + 1)
    return S.push([{"store": store, "id": rid, "updatedAt": _last[0], "data": data}], actor)


def stored(store, rid):
    c = S.db()
    row = c.execute("SELECT data FROM records WHERE store=? AND id=?", (store, rid)).fetchone()
    c.close()
    return json.loads(row[0]) if row else None


def reason(r):
    return (r.get("refused") or [{}])[0].get("reason", "")


def server_write(store, rid, data):
    with S._lock:
        c = S.db()
        rev = c.execute("SELECT COALESCE(MAX(rev),0) FROM records").fetchone()[0]
        S._upsert_record(c, store, rid, data, S.now_ms(), rev)
        c.commit()
        c.close()


BEFORE = {"stage": "survey", "trackerId": "T-TEST-1", "surveyor": "Made Up Surveyor"}
SEEDED = {"id": "cl-old-test-001", "incidentId": "old-test-001", "toldHow": "before",
          "toldOtherWayAt": 1700000000000, "toldOtherWayBy": None, "before": BEFORE}
server_write("claims", "cl-old-test-001", SEEDED)
server_write("claimnotes", "cn-old-test-001", {"id": "cn-old-test-001", "claimId": "cl-old-test-001",
                                                "incidentId": "old-test-001", "text": "made up", "from": "before"})

print("Who may import")
check("only the owner may import",
      P.may_import_old_claims("owner") and not any(P.may_import_old_claims(r) for r in OTHERS + ["supervisor"]))
check("OLD_CLAIM_IMPORTERS is the owner alone", P.OLD_CLAIM_IMPORTERS == frozenset({"owner"}))
P.assert_claim_roles(S.WRITE_ROLES)
was = P.OLD_CLAIM_IMPORTERS
P.OLD_CLAIM_IMPORTERS = frozenset({"owner", "office"})
try:
    P.assert_claim_roles(S.WRITE_ROLES)
    raised = False
except RuntimeError:
    raised = True
finally:
    P.OLD_CLAIM_IMPORTERS = was
check("an importer outside the drafters makes assert_claim_roles raise", raised)
P.assert_claim_roles(S.WRITE_ROLES)
check("step_problem is the push rule, public", R.step_problem is R._step_problem)

print("\nThe read boundary did not move")
for role in OTHERS:
    never = P.never_for({"id": "u-x", "role": role})
    got = [x for x in S.pull(0, actor={"id": "u-x", "role": role})["records"] if x["store"] in ("claims", "claimnotes")]
    check("%s: both stores never read, and none pulled" % role,
          {"claims", "claimnotes"} <= set(never) and not got)
for actor in (OWNER, SUP):
    recs = S.pull(0, actor=actor)["records"]
    ids = {(x["store"], x["id"]) for x in recs}
    check("%s pulls the old claim and its note" % actor["role"],
          {("claims", "cl-old-test-001"), ("claimnotes", "cn-old-test-001")} <= ids)

print("\nA device cannot make an old claim")
for actor in (OWNER, SUP):
    r = push(actor, "claims", "cl-old-test-002", {"id": "cl-old-test-002", "incidentId": "old-test-002"})
    check("%s: a new old claim draft is refused in the sentence" % actor["role"], reason(r) == SENTENCE)
r = push(SUP, "claims", "cl-old-test-003", {"id": "cl-old-test-003", "incidentId": "old-test-003",
                                            "toldHow": "before", "toldOtherWayAt": 1700000000000})
check("...and one claiming toldHow before is refused, nothing stored",
      r["applied"] == 0 and r.get("refused") and stored("claims", "cl-old-test-003") is None)
check("...nothing stored for the draft either", stored("claims", "cl-old-test-002") is None)

print("\nThe before block is the server's")
mine = dict(SEEDED, before=dict(BEFORE, stage="settled"), toldHow="phone",
            survey={"date": "2024-01-02", "surveyor": "Made Up Surveyor", "phone": "9876543210"})
r = push(SUP, "claims", "cl-old-test-001", mine)
got = stored("claims", "cl-old-test-001") or {}
check("the survey step lands, stamped by the supervisor",
      r["applied"] == 1 and (got.get("survey") or {}).get("by") == "u-sup")
check("before is byte-equal to the seeded one",
      json.dumps(got.get("before"), sort_keys=True) == json.dumps(BEFORE, sort_keys=True))
check("toldHow is still before", got.get("toldHow") == "before")

r = push(SUP, "claims", "cl-old-test-001", {k: v for k, v in got.items() if k != "before"})
check("a push without before does not remove it", (stored("claims", "cl-old-test-001") or {}).get("before") == BEFORE)

server_write("incidents", "inc-x", {"id": "inc-x", "date": "2024-01-01"})
r = push(SUP, "claims", "cl-inc-x", {"id": "cl-inc-x", "incidentId": "inc-x", "toldHow": "phone",
                                      "toldOtherWayAt": S.now_ms() - 1000, "before": {"stage": "survey"}})
got = stored("claims", "cl-inc-x")
check("an ordinary claim pushed with a before block is stored without it",
      r["applied"] == 1 and got is not None and "before" not in got)

print("\nThe old- incident id is reserved")
INC_SENTENCE = "an incident id starting old- is kept for the old claims' import"
for actor in (OWNER, SUP):
    r = push(actor, "incidents", "old-test-001", {"id": "old-test-001", "type": "accident",
                                                  "driverId": "d-madeup", "busId": "bus-x"})
    check("%s: a device incident with an old- id is refused in the sentence" % actor["role"],
          reason(r) == INC_SENTENCE and r["applied"] == 0)
check("...so nothing is stored and /claim/preview has no incident to find (404)",
      stored("incidents", "old-test-001") is None)
r = push(SUP, "incidents", "inc-ordinary-1", {"id": "inc-ordinary-1", "type": "accident",
                                               "driverId": "d-madeup", "busId": "bus-x"})
check("an ordinary incident id is still taken", r["applied"] == 1)

print("\nFollow-up notes")
r = push(SUP, "claimnotes", "cn-dev123456", {"id": "cn-dev123456", "claimId": "cl-old-test-001",
                                              "incidentId": "old-test-001", "text": "rang them",
                                              "from": "before", "grievance": "made up"})
got = stored("claimnotes", "cn-dev123456")
check("a new note with from/grievance is stored without them",
      r["applied"] == 1 and got is not None and "from" not in got and "grievance" not in got
      and got.get("by") == "u-sup")
r = push(SUP, "claimnotes", "cn-old-test-009", {"id": "cn-old-test-009", "claimId": "cl-old-test-001",
                                                 "incidentId": "old-test-001", "text": "rang them"})
check("a new cn-old- note is refused with the exact sentence", reason(r) == NOTE_SENTENCE)
check("...and nothing is stored", stored("claimnotes", "cn-old-test-009") is None)

print("\nRESULT: " + ("ALL PASS" if not fails else "%d FAILED -> %s" % (len(fails), fails)))
sys.exit(1 if fails else 0)
