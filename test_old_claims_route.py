#!/usr/bin/env python3
"""POST /claim/import-old, over a real S.Handler (old-claims-in-app-contract.md 2.1, 2.2, 5, 6.1 rule 3, 8).

  * one transaction per batch: a write that fails leaves nothing, and a replay changes nothing
  * only the owner: every other role is 403 and the records table is byte-identical
  * the existence read sees tombstones: a deleted cl-old- id is `already`, never written again
  * a supervisor cannot leave a tombstone for a claim that was never brought in

Every fixture is made up. Broken on purpose: the existence read ignoring tombstones, a supervisor let through, and a
commit per claim each go red.

    /usr/bin/python3 test_old_claims_route.py
"""
import json
import os
import statistics
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request

os.environ["DB_PATH"] = tempfile.mktemp(suffix=".db")
os.environ.pop("ENABLE_DEMO_SEED", None)
for k in ("DATABASE_URL", "TURSO_URL", "TURSO_DATABASE_URL"):
    os.environ.pop(k, None)
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import sync_server as S  # noqa: E402
import insurance_rules as R  # noqa: E402

fails = []


def check(name, cond):
    print(("  ok  " if cond else " FAIL ") + name)
    if not cond:
        fails.append(name)


ROLES = ["owner", "supervisor", "office", "crewmanager", "store", "mechanic", "driver", "conductor"]
TOK = {}


def make_login(uid, role):
    c = S.db()
    c.execute("INSERT INTO users(id,name,role,salt,pin_hash) VALUES(?,?,?,?,?)", (uid, "Made " + role, role, "salt-" + uid, "x"))
    c.commit()
    c.close()
    TOK[role] = S._make_token(uid, "salt-" + uid)


for r in ROLES:
    make_login("u-" + r, r)


def seed(store, rid, data):
    with S._lock:
        c = S.db()
        rev = S._base_rev(c)
        S._upsert_record(c, store, rid, data, 1700000000000, rev)
        c.commit()
        c.close()


def table():
    c = S.db()
    rows = c.execute("SELECT store,id,data,updatedAt,rev FROM records ORDER BY store,id").fetchall()
    c.close()
    return [tuple(r) for r in rows]


def row(store, rid):
    c = S.db()
    r = c.execute("SELECT data,rev FROM records WHERE store=? AND id=?", (store, rid)).fetchone()
    c.close()
    return (json.loads(r[0]), r[1]) if r else (None, None)


seed("buses", "bus-1", {"id": "bus-1", "regNo": "MH40AB1234"})
seed("buses", "bus-2", {"id": "bus-2", "regNo": "MH40AB5678"})
seed("buses", "bus-3", {"id": "bus-3", "regNo": "MH31ZZ0001"})
seed("claims", "cl-inc-a", {"id": "cl-inc-a", "incidentId": "inc-a", "busId": "bus-2", "toldOtherWayAt": 1700000000000,
                            "claimNo": "TEST/CN/1", "accidentAt": 1699000000000})
seed("claims", "cl-inc-b", {"id": "cl-inc-b", "incidentId": "inc-b", "busId": "bus-3", "toldOtherWayAt": 1700000000000,
                            "claimNo": "TEST/CN/2"})

srv = S.ThreadingHTTPServer(("127.0.0.1", 0), S.Handler)
threading.Thread(target=srv.serve_forever, daemon=True).start()
base = "http://127.0.0.1:%d" % srv.server_address[1]


def http(method, path, body=None, token=None):
    req = urllib.request.Request(base + path, method=method, data=json.dumps(body).encode() if body is not None else None,
                                 headers=dict({"Content-Type": "application/json"},
                                              **({"Authorization": "Bearer " + token} if token else {})))
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status, json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"{}")


def item(tid, **kw):
    d = {"trackerId": tid, "stage": "Survey", "toldOn": "2026-11-01", "vehicle": "mh 40 ab 1234 ", "place": "Made Up Road"}
    d.update(kw)
    return d


BATCH = [
    item("T-1", accidentDay="2026-10-30", claimNo="OLD/1", insurer="Made Insurer", mode=["OD"], fileId="a" * 12,
         folderId="bad id!", surveyor={"name": "Made Surveyor", "phone": "98 765-4321"}, amountClaimed=5000,
         registeredOn="2026-11-02", nextAction={"text": "Call the surveyor", "due": "2026-12-30"}),
    item("T-2", vehicle="no such bus"),
    item("T-3", stage=" Settled "),
    item("T-4", claimNo=" test/cn/1 "),
    item("T-5", accidentDay="2026-13-45"),
]

print("Owner, one batch of every outcome")
st, b = http("POST", "/claim/import-old", {"claims": BATCH}, TOK["owner"])
res = b.get("results") or []
check("200 with ok", st == 200 and b.get("ok") is True)
check("counts: added 2, already 0, refused 3", (b.get("added"), b.get("already"), b.get("refused")) == (2, 0, 3))
check("results are in request order",
      [r.get("trackerId") for r in res] == ["T-1", "T-2", "T-3", "T-4", "T-5"]
      and [r.get("outcome") for r in res] == ["added", "added", "refused", "refused", "refused"])
check("linksOff names the bad folder, only on the added one", res and res[0].get("linksOff") == ["folder"] and "linksOff" not in res[1])
check("not_open", res[2].get("code") == "not_open" and res[2].get("field") == "stage")
check("same_claim_no carries its match", res[3].get("code") == "same_claim_no"
      and (res[3].get("match") or {}).get("claimId") == "cl-inc-a" and (res[3].get("match") or {}).get("reg") == "MH40AB5678")
check("bad_record names the field", res[4].get("code") == "bad_record" and res[4].get("field") == "accidentDay")
check("claimId set for each", res[0].get("claimId") == "cl-old-T-1")

at = b.get("at")
c1, rev1 = row("claims", "cl-old-T-1")
n1, nrev1 = row("claimnotes", "cn-old-T-1")
c2, _ = row("claims", "cl-old-T-2")
check("claim 1 is bus-1 across spacing and padding", c1 and c1.get("busId") == "bus-1" and c1["before"]["vehicle"] == "mh 40 ab 1234")
check("claim 2 has no bus and no note", c2 and "busId" not in c2 and row("claimnotes", "cn-old-T-2")[0] is None)
check("claim shape (4.1)", c1 and c1["incidentId"] == "old-T-1" and c1["toldHow"] == "before" and c1["toldOtherWayBy"] is None
      and c1["claimNo"] == "OLD/1" and c1["survey"]["name"] == "Made Surveyor" and c1["estimate"]["amount"] == 5000
      and c1["estimate"]["date"] == "2026-11-02" and c1["before"]["mode"] == ["od"] and c1["before"]["stage"] == "survey"
      and c1["before"]["fileId"] == "a" * 12 and c1["before"]["folderId"] is None and c1["_byRole"] == "owner")
check("note shape (4.2)", n1 and n1["claimId"] == "cl-old-T-1" and n1["lookAgain"] == "2026-12-30" and n1["from"] == "before"
      and n1["text"] == "Call the surveyor")
stamps = [c1["before"]["at"], c1["updatedAt"], c1["claimNoAt"], c1["survey"]["at"], c1["estimate"]["at"], n1["at"],
          c2["before"]["at"], c2["updatedAt"]]
check("every import stamp equals the batch's at", all(x == at for x in stamps))
check("nothing stored for the refused", all(row("claims", "cl-old-" + t)[0] is None for t in ("T-3", "T-4", "T-5")))

print("\nEvery other role")
before = table()
for role in ROLES[1:]:
    st, b = http("POST", "/claim/import-old", {"claims": [item("T-9")]}, TOK[role])
    check(role + ": 403 no_permission", st == 403 and b.get("code") == "no_permission")
check("records table byte-identical after them", table() == before)
st, b = http("POST", "/claim/import-old", {"claims": [item("T-9")]})
check("no token: 401 unauthorized", st == 401 and b.get("code") == "unauthorized")
check("...and still nothing written", table() == before)

print("\nA rerun")
t0 = table()
st, b = http("POST", "/claim/import-old", {"claims": BATCH}, TOK["owner"])
check("added 0, the two are already", (b.get("added"), b.get("already"), b.get("refused")) == (0, 2, 3)
      and [r["outcome"] for r in b["results"][:2]] == ["already", "already"])
check("rows, revs and data unchanged", table() == t0)

print("\nA supervisor's step survives a rerun")
cl, _ = row("claims", "cl-old-T-1")
cl["survey"] = {"name": "Changed By Supervisor", "phone": "", "date": None}
cl["updatedAt"] = S.now_ms() + 5
pst = S.push([{"store": "claims", "id": "cl-old-T-1", "updatedAt": cl["updatedAt"], "data": cl}],
             {"id": "u-supervisor", "role": "supervisor", "name": "Made supervisor"})
check("the supervisor's write landed", (row("claims", "cl-old-T-1")[0].get("survey") or {}).get("name") == "Changed By Supervisor"
      or print(pst))
t1 = table()
st, b = http("POST", "/claim/import-old", {"claims": BATCH}, TOK["owner"])
check("third run: still already, step kept", b.get("already") == 2 and table() == t1
      and row("claims", "cl-old-T-1")[0]["survey"]["name"] == "Changed By Supervisor")

print("\nAny state: a tombstone is `already`")
seed("claims", "cl-old-T-GONE", {"id": "cl-old-T-GONE", "incidentId": "old-T-GONE", "_deleted": True})
t2 = table()
st, b = http("POST", "/claim/import-old", {"claims": [item("T-GONE")]}, TOK["owner"])
check("a deleted old claim answers already and is not rewritten",
      b.get("results") and b["results"][0]["outcome"] == "already" and table() == t2)

print("\nOne transaction")
t3 = table()
real, calls = S._upsert_record, [0]


def flaky(*a, **kw):
    calls[0] += 1
    if calls[0] == 2:
        raise RuntimeError("made-up failure")
    return real(*a, **kw)


S._upsert_record = flaky
try:
    st, b = http("POST", "/claim/import-old", {"claims": [item("T-F1"), item("T-F2")]}, TOK["owner"])
finally:
    S._upsert_record = real
check("503 unavailable", st == 503 and b.get("code") == "unavailable")
check("neither claim is stored, nothing else moved",
      row("claims", "cl-old-T-F1")[0] is None and row("claims", "cl-old-T-F2")[0] is None and table() == t3)

print("\nShape and the delete guard")
check("51 items: 400 bad_request", http("POST", "/claim/import-old", {"claims": [item("T-%d" % i) for i in range(51)]},
                                        TOK["owner"])[0] == 400)
check("no items, and not a list: 400", http("POST", "/claim/import-old", {"claims": []}, TOK["owner"])[0] == 400
      and http("POST", "/claim/import-old", {"claims": "x"}, TOK["owner"])[0] == 400)
t4 = table()
r = S.push([{"store": "claims", "id": "cl-old-never", "updatedAt": S.now_ms(),
             "data": {"id": "cl-old-never", "incidentId": "old-never", "_deleted": True}}],
           {"id": "u-supervisor", "role": "supervisor", "name": "Made supervisor"})
check("supervisor delete of cl-old-never refused with the sentence",
      R.OLD_CLAIM_IMPORT_ONLY in json.dumps(r.get("refused")) and row("claims", "cl-old-never")[0] is None and table() == t4)

print("\n/v1")
st, b = http("POST", "/v1/claim/import-old", {"claims": [item("T-V1")]}, TOK["owner"])
check("/v1/claim/import-old answers as the bare path", st == 200 and b.get("added") == 1)

print("\nMeasure (contract 8): batch of 20, 120-claim file, 300 buses, 40 claims, SQLite; not measured on Postgres")
for i in range(300):
    seed("buses", "m-bus-%d" % i, {"id": "m-bus-%d" % i, "regNo": "MH12XX%04d" % i})
for i in range(40):
    seed("claims", "cl-m-%d" % i, {"id": "cl-m-%d" % i, "incidentId": "m-%d" % i, "busId": "m-bus-%d" % i,
                                   "toldOtherWayAt": 1700000000000, "claimNo": "MEAS/%d" % i})
times = []
for run in range(5):
    chunk = [item("M-%d-%d" % (run, i), vehicle="MH12XX%04d" % i, claimNo="N/%d/%d" % (run, i),
                  nextAction={"text": "made up", "due": "2026-12-30"}) for i in range(20)]
    t = time.perf_counter()
    st, b = http("POST", "/claim/import-old", {"claims": chunk}, TOK["owner"])
    times.append((time.perf_counter() - t) * 1000)
    assert st == 200 and b["added"] == 20
print("  batch of 20 over HTTP, ms: median %.0f, worst %.0f, runs %s" % (statistics.median(times), max(times),
                                                                          [round(x) for x in times]))

srv.shutdown()
print("\nRESULT: " + ("ALL PASS" if not fails else "%d FAILED -> %s" % (len(fails), fails)))
sys.exit(1 if fails else 0)
