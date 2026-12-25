#!/usr/bin/env python3
"""The insurance claim's store, its push guard and its read boundary.

insurance-claim-mail-contract.md §3 and §6. Three things this file exists to
hold, each because getting it wrong is silent:

  * "Sent" is the server's word. A phone that pushes `sentAt` must not be able
    to make an accident look intimated -- that is the one lie this feature could
    tell the owner, and Attention would believe it.
  * The claim reaches the owner and the supervisor and nobody else, and /pull's
    SQL skips the store for everybody else rather than reading and redacting it.
  * A sent or told claim survives its incident; an unsent one dies with it.

Every check below was broken on purpose and seen to go red (the mutations are
listed in the build report).

    /usr/bin/python3 test_claim_guard.py
"""
import json
import os
import re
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
import claim_mail as M  # noqa: E402

fails = []
OWNER = {"id": "u-own", "role": "owner"}
SUP = {"id": "u-sup", "role": "supervisor"}
OTHERS = ["crewmanager", "office", "store", "mechanic", "driver", "conductor"]


def check(name, cond):
    print(("  ok  " if cond else " FAIL ") + name)
    if not cond:
        fails.append(name)


_last_upd = [0]


def push(actor, store, rid, data, upd=None):
    # Each default stamp is later than the one before: two pushes of one record in the same millisecond made the
    # second "stale" on a fast CI runner (16 Dec), and the check after it failed for a reason it does not test.
    if upd is None:
        upd = _last_upd[0] = max(S.now_ms(), _last_upd[0] + 1)
    return S.push([{"store": store, "id": rid, "updatedAt": upd, "data": data}], actor)


def stored(store, rid):
    c = S.db()
    row = c.execute("SELECT data FROM records WHERE store=? AND id=?", (store, rid)).fetchone()
    c.close()
    return json.loads(row[0]) if row else None


def reason(r):
    return (r.get("refused") or [{}])[0].get("reason", "")


def server_write(rid, data):
    """What claimSend does after the mail server accepts: a server write, not a push."""
    with S._lock:
        c = S.db()
        rev = c.execute("SELECT COALESCE(MAX(rev),0) FROM records").fetchone()[0]
        S._upsert_record(c, "claims", rid, data, S.now_ms(), rev)
        c.commit()
        c.close()


print("Who may read and write a claim")
check("owner and supervisor write claims", S.may_write("owner", "claims") and S.may_write("supervisor", "claims"))
for r in OTHERS:
    check("%-11s may not write a claim" % r, not S.may_write(r, "claims"))
check("the claim's writers are the incident's writers, one set object",
      S.WRITE_ROLES["claims"] is S.WRITE_ROLES["incidents"])
check("its readers are exactly owner and supervisor", P.read_roles("claims") == {"owner", "supervisor"})
check("senders: owner and supervisor", P.CLAIM_SENDERS == {"owner", "supervisor"}
      and P.may_send_claim("owner") and not P.may_send_claim("store"))
check("drafters are the claim's readers", set(P.CLAIM_DRAFTERS) == set(P.read_roles("claims")))
check("/health's permsOk holds", S.perms_ok())

rec = {"store": "claims", "id": "cl-x", "rev": 1, "updatedAt": S.now_ms(),
       "data": {"id": "cl-x", "incidentId": "x", "sentBody": "Driving licence: RJ14 2020 1234567"}}
for r in OTHERS:
    a = {"id": "u-" + r, "role": r, "crewId": "c", "busId": "b"}
    check("%-11s receives no claim" % r, S.redact_for(a, rec) is None)
    check("%-11s ...and /pull's SQL skips the store" % r, "claims" in S._never_for(a))
for a in (OWNER, SUP):
    check("%-10s receives the claim whole" % a["role"], (S.redact_for(a, rec) or {}).get("data") == rec["data"])
    check("%-10s ...and the store is not skipped" % a["role"], "claims" not in S._never_for(a))

# The import-time assertion is the thing that makes these sets unable to drift. Break it on purpose.
broken = dict(S.WRITE_ROLES, claims={"owner", "supervisor", "office"})
try:
    P.assert_claim_roles(broken)
    raised = False
except RuntimeError:
    raised = True
check("a claim writer the read table does not name is refused at import", raised)
try:
    P.assert_claim_roles(dict(S.WRITE_ROLES, incidents={"owner"}))
    raised = False
except RuntimeError:
    raised = True
check("...and so is an incident writer the claim does not follow", raised)

print("\nThe incident: photos and the bus (contract §6.3)")
INC = {"id": "inc-1", "driverId": "d1", "busId": "bus-1", "type": "accident", "note": "Hit a divider",
       "cost": 0, "at": S.now_ms() - 3600000, "by": "u-sup"}
r = push(SUP, "incidents", "inc-1", dict(INC, photos=["data:image/jpeg;base64,AAAA"] * 2))
check("a supervisor logs an accident with two photos", r["applied"] == 1 and len(stored("incidents", "inc-1")["photos"]) == 2)
r = push(SUP, "incidents", "inc-1", dict(INC, photos=["https://x/%d.jpg" % i for i in range(7)]))
check("a seventh photo is refused by name", r["rejected"] == 1 and "at most 6" in reason(r))
r = push(SUP, "incidents", "inc-1", dict(INC, busId=7))
check("a bus that is not an id is refused", r["rejected"] == 1 and "bus" in reason(r))
v1 = {k: v for k, v in INC.items()}
v1["photo"] = "https://x/v1.jpg"
r = push(SUP, "incidents", "inc-1", v1)
check("a v1 save without `photos` keeps them (carried over)", r["applied"] == 1
      and len(stored("incidents", "inc-1").get("photos") or []) == 2 and stored("incidents", "inc-1")["photo"])

print("\nThe claim draft")
CL = {"id": "cl-inc-1", "incidentId": "inc-1", "driverId": "d1", "place": "NH 48 near Shahpura",
      "note": "Hit a divider at night", "attach": {"licFront": True}}
r = push(SUP, "claims", "cl-inc-1", dict(CL))
check("a supervisor keeps a draft", r["applied"] == 1 and stored("claims", "cl-inc-1")["place"].startswith("NH 48"))
r = push({"id": "u-st", "role": "store"}, "claims", "cl-inc-1", dict(CL, place="x"))
check("a storekeeper may not", r["rejected"] == 1 and stored("claims", "cl-inc-1")["place"].startswith("NH 48"))
r = push(SUP, "claims", "cl-other", dict(CL, id="cl-other"))
check("the id must be cl-<incidentId>", r["rejected"] == 1 and "cl-<incident id>" in reason(r))
r = push(SUP, "claims", "cl-inc-1", dict(CL, place="x" * 201))
check("a place over 200 characters is refused", r["rejected"] == 1 and "200" in reason(r))
r = push(SUP, "claims", "cl-inc-1", dict(CL, photos=["u"] * 13))
check("a thirteenth claim photo is refused", r["rejected"] == 1 and "12" in reason(r))
r = push(SUP, "claims", "cl-inc-1", dict(CL, attach={"paper": "yes"}))
check("a tick that is not yes/no is refused", r["rejected"] == 1)

print("\nSent is the server's word (contract §6.2)")
forged = dict(CL, sentAt=S.now_ms(), sentBy="u-sup", sentTo=["x@example.invalid"], note="changed")
r = push(SUP, "claims", "cl-inc-1", forged)
got = stored("claims", "cl-inc-1")
check("a pushed sentAt is not stored", r["applied"] == 1 and "sentAt" not in got and "sentTo" not in got)
check("...while the rest of the draft lands", got["note"] == "changed")
r = push(SUP, "claims", "cl-inc-1", dict(CL, claimNo="CLM-1"))
check("a claim number before the insurer is told is refused", r["rejected"] == 1 and "told" in reason(r))

sent = dict(stored("claims", "cl-inc-1"), sentAt=S.now_ms(), sentBy="u-own", sentByName="Owner",
            sentTo=["claims@insurer.example"], sentBody="the body", sentSubject="subj", sentAttached=["Damage photo 1"])
server_write("cl-inc-1", sent)
r = push(SUP, "claims", "cl-inc-1", dict(CL, note="a late draft", place="elsewhere"), upd=S.now_ms() + 1000)
got = stored("claims", "cl-inc-1")
check("a draft arriving after the send is not refused...", r["applied"] == 1 and r["rejected"] == 0)
check("...and changes nothing that was sent", got["note"] == "changed" and got["sentBody"] == "the body"
      and got["place"] == CL["place"])
r = push(SUP, "claims", "cl-inc-1", dict(got, sentTo=["attacker@example.invalid"]), upd=S.now_ms() + 2000)
check("a sent record cannot be re-addressed", stored("claims", "cl-inc-1")["sentTo"] == ["claims@insurer.example"])
r = push(SUP, "claims", "cl-inc-1", dict(got, toldOtherWayAt=S.now_ms(), toldHow="phone"), upd=S.now_ms() + 3000)
check("a sent claim cannot also be marked told", "toldOtherWayAt" not in stored("claims", "cl-inc-1"))
r = push(SUP, "claims", "cl-inc-1", dict(got, claimNo="CLM/2026/001"), upd=S.now_ms() + 4000)
got = stored("claims", "cl-inc-1")
check("the claim number is written on a sent claim", r["applied"] == 1 and got["claimNo"] == "CLM/2026/001")
check("...with who wrote it, from the token", got["claimNoBy"] == "u-sup" and got["claimNoAt"] > 0)
r = push(OWNER, "claims", "cl-inc-1", dict(got, claimNoBy="u-forged"), upd=S.now_ms() + 5000)
check("a forged claimNoBy is put back", stored("claims", "cl-inc-1")["claimNoBy"] == "u-sup")
r = push(OWNER, "claims", "cl-inc-1", dict(got, _deleted=True), upd=S.now_ms() + 6000)
check("a sent claim is never deleted", r["rejected"] == 1 and "never deleted" in reason(r)
      and not stored("claims", "cl-inc-1").get("_deleted"))

print("\nTold the insurer another way (contract §6.2 step 6)")
push(SUP, "incidents", "inc-2", dict(INC, id="inc-2"))
base = {"id": "cl-inc-2", "incidentId": "inc-2", "busId": "bus-1"}
r = push(SUP, "claims", "cl-inc-2", dict(base, toldOtherWayAt=S.now_ms(), toldHow="fax"))
check("a way that is not phone/portal/agent is refused", r["rejected"] == 1 and "phone, portal or agent" in reason(r))
r = push(SUP, "claims", "cl-inc-2", dict(base, toldOtherWayAt=S.now_ms() + 3600000, toldHow="phone"))
check("a time later than now is refused", r["rejected"] == 1 and "later than now" in reason(r))
r = push(SUP, "claims", "cl-inc-2", dict(base, toldOtherWayAt=S.now_ms() - 60000, toldHow="portal",
                                         toldRef="PRT-88", toldOtherWayBy="u-forged", claimNo="P-1"))
got = stored("claims", "cl-inc-2")
check("told is recorded, by the token's login", r["applied"] == 1 and got["toldOtherWayBy"] == "u-sup")
check("...and a claim number may come with it", got["claimNo"] == "P-1")
r = push(OWNER, "claims", "cl-inc-2", dict(got, toldHow="agent", toldRef="changed"), upd=S.now_ms() + 1000)
got = stored("claims", "cl-inc-2")
check("told is frozen once recorded", got["toldHow"] == "portal" and got["toldRef"] == "PRT-88")

print("\nDeleting the incident (contract §6.5)")
push(SUP, "incidents", "inc-3", dict(INC, id="inc-3"))
push(SUP, "claims", "cl-inc-3", {"id": "cl-inc-3", "incidentId": "inc-3", "place": "x"})
push(OWNER, "incidents", "inc-3", dict(INC, id="inc-3", _deleted=True), upd=S.now_ms() + 1000)
check("an unsent claim dies with its incident", (stored("claims", "cl-inc-3") or {}).get("_deleted") is True)
page = S.pull(0, actor=SUP)
tomb = [x for x in page["records"] if x["store"] == "claims" and x["id"] == "cl-inc-3"]
check("...as a tombstone devices pull", tomb and tomb[0]["data"].get("_deleted") is True)
push(OWNER, "incidents", "inc-1", dict(INC, _deleted=True), upd=S.now_ms() + 9000)
push(OWNER, "incidents", "inc-2", dict(INC, id="inc-2", _deleted=True), upd=S.now_ms() + 9000)
check("a sent claim outlives its incident", stored("claims", "cl-inc-1").get("sentAt") and not stored("claims", "cl-inc-1").get("_deleted"))
check("a told claim outlives its incident", not stored("claims", "cl-inc-2").get("_deleted"))
# Only the owner says that an accident is not claimed, and only the owner takes that back. A supervisor may delete an accident:
# with the claim went the mark, and the same accident written down again was one to be claimed.
push(OWNER, "incidents", "inc-9", dict(INC, id="inc-9"), upd=S.now_ms() + 1000)
push(OWNER, "claims", "cl-inc-9", {"id": "cl-inc-9", "incidentId": "inc-9", "closed": {"how": "notclaimed", "why": "Cheaper to repair"}}, upd=S.now_ms() + 1000)
check("(an accident the owner marked not claimed)", ((stored("claims", "cl-inc-9") or {}).get("closed") or {}).get("how") == "notclaimed")
push(SUP, "incidents", "inc-9", dict(INC, id="inc-9", _deleted=True), upd=S.now_ms() + 9000)
check("the mark outlives its accident, whoever deletes it", stored("incidents", "inc-9").get("_deleted") is True
      and not stored("claims", "cl-inc-9").get("_deleted") and stored("claims", "cl-inc-9")["closed"]["how"] == "notclaimed")

print("\nInsurers in the garage settings (contract §6.4)")
G = {"key": "garage", "name": "Test Garage", "labourRate": 400}
push(OWNER, "meta", "garage", dict(G))
INS = {"id": "ins-1", "name": "Example General", "email": "claims@insurer.example", "cc": [], "hours": None}
r = push(SUP, "meta", "garage", dict(G, insurers=[INS], policyInsurer={"AB12/34": "ins-1"}))
check("a supervisor adds an insurer and links a policy", r["applied"] == 1
      and stored("meta", "garage")["insurers"][0]["name"] == "Example General")
r = push(SUP, "meta", "garage", dict(G, insurers=[dict(INS, email="claims@insurer.example, two@x.example")]))
check("two addresses in one is refused", r["rejected"] == 1 and "one email address" in reason(r))
r = push(SUP, "meta", "garage", dict(G, insurers=[INS, dict(INS, id="ins-2", name=" example  GENERAL ")]))
check("the same name, ignoring case and spaces, is refused", r["rejected"] == 1 and "already" in reason(r))
r = push(SUP, "meta", "garage", dict(G, insurers=[dict(INS, hours=0)]))
check("hours out of 1..720 are refused", r["rejected"] == 1 and "1 to 720" in reason(r))
r = push(SUP, "meta", "garage", dict(G, insurers=[dict(INS, cc=["agent@broker.example"], email="")]))
check("an insurer with no address yet, and an agent copied, is allowed", r["applied"] == 1)
r = push(SUP, "meta", "garage", dict(G, policyInsurer={"CD/9": "ins-1"}), upd=S.now_ms() + 1000)
links = stored("meta", "garage")["policyInsurer"]
check("a second link keeps the first (merged by key)", links.get("AB12/34") == "ins-1" and links.get("CD/9") == "ins-1")
legacy = dict(stored("meta", "garage"))
legacy["insurers"] = [{"id": "ins-old", "name": "", "email": "not an address"}]
c = S.db()
c.execute("UPDATE records SET data=? WHERE store='meta' AND id='garage'", (json.dumps(legacy),))
c.commit()
c.close()
v1save = {k: v for k, v in legacy.items() if not k.startswith("_")}
v1save["labourRate"] = 450
r = push(OWNER, "meta", "garage", v1save, upd=S.now_ms() + 2000)
check("a v1 save carrying the list through unchanged is never refused for it", r["applied"] == 1)
check("the policy key rule is the contract's example", M.norm_policy(" ab 12 / 34 ") == "AB12/34")

print("\nThe v2 client registers the store")
db_js = open(os.path.join(HERE, "v2", "db.js"), encoding="utf-8").read()
sync_js = open(os.path.join(HERE, "v2", "sync.js"), encoding="utf-8").read()
caps_js = open(os.path.join(HERE, "v2", "caps.js"), encoding="utf-8").read()
check("v2/db.js declares claims keyed by id", re.search(r"\bclaims\s*:\s*'id'", db_js) is not None)
ver = re.search(r"const DB_VERSION\s*=\s*(\d+)", db_js)
check("...behind DB_VERSION 30, or no device creates the object store", ver and int(ver.group(1)) >= 30)
stores = (re.search(r"const STORES = \[[\s\S]*?\];", sync_js) or [""])
stores = stores.group(0) if hasattr(stores, "group") else ""
stores = re.sub(r"//.*$", " ", re.sub(r"/\*[\s\S]*?\*/", " ", stores), flags=re.M)
check("v2/sync.js pushes and pulls it", "'claims'" in stores)
check("v2/sync.js exports claimPreview and claimSend",
      re.search(r"return \{[^}]*\bclaimPreview\b[^}]*\bclaimSend\b", sync_js) is not None)
check("v2/caps.js gives sendClaim to owner and supervisor",
      re.search(r"sendClaim:\s*\['owner',\s*'supervisor'\]", caps_js) is not None)

print("\nRESULT: " + ("ALL PASS" if not fails else "%d FAILED -> %s" % (len(fails), fails)))
sys.exit(1 if fails else 0)
