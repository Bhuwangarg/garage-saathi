"""Round 2c (26 Nov 2026): the server's half of "a data answer goes only to the person who asked for it".

The old app's worker (sw.js) answers every same-origin GET from its cache by ADDRESS and keeps whatever it fetches;
on a PC with both apps open a mechanic signing in to the new app after the owner was handed the owner's pull answers
(the audit's x4, evidence/round2c-check). It leaves alone anything under /v2/. So the new app asks every GET of its
under /v2/data/ (v2/sync.js ownAnswer), and the server:

1. answers each path in OWN_ANSWER_ROUTES under /v2/data/ exactly as the plain path: the same handler, the same
   session checks, the same answer;
2. says Cache-Control: no-store on every one of those answers, refusals included: an answer for one person is never
   kept by any cache, the browser's own included;
3. answers them the same through the live host's rewrite (/api/index?__p=..., vercel.json), where the path reaches
   the function as a query parameter;
4. GUARD: answers nothing else under /v2/data/ (not a file, not a POST, not another route), and still answers the
   plain paths exactly as before -- the old app asks them, and so does an open page of the build before this one
   until it moves; /v2/pull, a protocol version it does not speak, is still not found.

    /usr/bin/python3 test_v2_own_answers.py
    V2OA_ROOT=<export of aa7c3ad> /usr/bin/python3 test_v2_own_answers.py     (red: aa7c3ad has none of 1-3)

No PIN is printed: the owner is given a random one in this process, on a temp database.
"""
import json
import os
import secrets
import sys
import tempfile
import threading
import urllib.error
import urllib.request

os.environ["DB_PATH"] = tempfile.mktemp(suffix=".db")
os.environ["ENABLE_DEMO_SEED"] = "1"
for _k in ("DATABASE_URL", "TURSO_URL", "TURSO_DATABASE_URL", "TURSO_AUTH_TOKEN", "VERCEL", "VERCEL_GIT_COMMIT_SHA",
           "ECHALLAN_API_KEY", "ANTHROPIC_API_KEY", "ALLOWED_ORIGIN", "SESSION_TTL_SEC"):
    os.environ.pop(_k, None)
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.environ.get("V2OA_ROOT") or HERE)
sys.path.insert(0, ROOT)
os.chdir(ROOT)

import sync_server as S  # noqa: E402
from http.server import ThreadingHTTPServer  # noqa: E402

FAILS = []


def check(label, cond, detail=""):
    print("  %s  %s%s" % ("ok " if cond else "FAIL", label, "" if cond else "\n        " + str(detail)[:400]))
    if not cond:
        FAILS.append(label)


S.db().close()
S.bootstrap()
srv = ThreadingHTTPServer(("127.0.0.1", 0), S.Handler)
PORT = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()


def ask(path, token=None, method="GET", body=None):
    req = urllib.request.Request("http://127.0.0.1:%d%s" % (PORT, path), method=method,
                                 data=None if body is None else json.dumps(body).encode())
    if token:
        req.add_header("Authorization", "Bearer " + token)
    if body is not None:
        req.add_header("Content-Type", "application/json")
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status, {k.lower(): v for k, v in r.headers.items()}, r.read()
    except urllib.error.HTTPError as e:
        return e.code, {k.lower(): v for k, v in e.headers.items()}, e.read()


def sign_in(uid):
    c = S.db()
    role = c.execute("SELECT role FROM users WHERE id=?", (uid,)).fetchone()[0]
    c.close()
    while True:
        pin = "%04d" % secrets.randbelow(10000)
        if len(set(pin)) > 1 and not S.pin_refusal(uid, role, pin):
            break
    S.set_pin(uid, pin)
    st, _, body = ask("/auth/login", method="POST", body={"userId": uid, "pin": pin})
    assert st == 200, "could not sign %s in: %s" % (uid, st)
    return json.loads(body)["token"]


def records(body):
    try:
        return sorted((r["store"], r["id"]) for r in json.loads(body).get("records", []))
    except Exception:
        return None


OWNER = sign_in("u-owner")
REG = "RJ14 PA 0101"
# Each route of the new app's, as the new app asks it (v2/sync.js), and what of its answer must be the same.
ASKED = [
    ("/pull?since=0&deviceId=dev-own1234&renew=1", "records"),
    ("/pull?since=0&deviceId=dev-own1234&store=meta%2Cusers%2Cbuses%2Cdrivers&renew=1", "records"),
    ("/pull?since=0&deviceId=dev-own1234&defer=gpsevents&renew=1", "records"),
    ("/my/coaching", "body"),
    ("/my/reviews", "body"),
    ("/gps?busId=bus-x&odo=0&reg=" + REG.replace(" ", "%20"), "status"),
    ("/gps/latest?reg=" + REG.replace(" ", "%20"), "body"),     # its 404 says "no telemetry", not "not found"
    ("/gps/fleet", "body"),
    ("/challans?rc_no=" + REG.replace(" ", "%20"), "status"),
    ("/health", "status"),
    ("/roster", "body"),
    # CHANGED ON PURPOSE, round 6b (item 1): the server's crew-review answer is one of the new app's own answers. Its
    # body carries the moment it was worked out (`asOf`), so two askings are the same answer less that.
    ("/crew/reviews", "answer"),
    # Bus timing (docs/v2/plan/bus-timing-ui.md 0.3): owner and supervisor read these through ownAnswer().
    ("/bus/now", "body"),
    ("/bus/day?date=2026-12-10", "body"),
    ("/bus/fix", "body"),
    # 16 Dec: the owner's change log (saathi-next-changelog-ui.md). The same rows either way.
    ("/changelog?limit=50", "body"),
    # An older month of the crew hazri (docs/v2/plan/crew-hazri-contract.md §10.2). Its body carries `serverTime`,
    # so, as with the crew reviews, two askings are the same answer less that.
    ("/hazri/month?ym=2026-12", "answer"),
    ("/insurance/active", "status"),
    ("/push/vapid", "body"),          # the key a browser needs for the alerts (saathi-next-follow-up-ui.md section 5)
]


def same(plain, own, what):
    if plain[0] != own[0]:
        return False
    if what == "records":
        return bool(records(plain[2])) and records(plain[2]) == records(own[2])     # not two empty answers
    if what == "body":
        return plain[2] == own[2]
    if what == "answer":
        try:
            a, b = json.loads(plain[2]), json.loads(own[2])
        except Exception:
            return False
        a.pop("asOf", None)
        b.pop("asOf", None)
        a.pop("serverTime", None)
        b.pop("serverTime", None)
        return a == b and ("crew" in a or "records" in a)
    return True


try:
    routes = sorted(getattr(S, "OWN_ANSWER_ROUTES", ()))
    check("the server keeps a list of the new app's own answers (OWN_ANSWER_ROUTES)", len(routes) >= 9, routes)
    covered = sorted({p.split("?")[0] for p, _ in ASKED})
    check("...and this check asks every path on it", covered == routes, (covered, routes))

    # ---- 1 and 2 ----
    for p, what in ASKED:
        plain = ask(p, OWNER)
        own = ask("/v2/data" + p, OWNER)
        check("%s under /v2/data/ is answered as %s (%s)" % (p.split("?")[0], p.split("?")[0], what),
              same(plain, own, what), (plain[0], own[0], own[2][:160]))
        check("...and never kept by a cache: Cache-Control: no-store (%s)" % p.split("?")[0],
              own[1].get("cache-control") == "no-store", own[1].get("cache-control"))
    for p in ("/pull?since=0&deviceId=dev-own1234&renew=1", "/my/coaching", "/my/reviews", "/gps?busId=b&reg=x", "/challans?rc_no=x",
              "/crew/reviews", "/changelog"):
        plain = ask(p)
        own = ask("/v2/data" + p)
        check("with no session, %s under /v2/data/ is refused as the plain path is (%d), and the refusal is not kept"
              % (p.split("?")[0], plain[0]),
              plain[0] == 401 and own[0] == 401 and own[1].get("cache-control") == "no-store", (plain[0], own[0], own[1].get("cache-control")))

    # ---- 3: the live host ----
    a = ask("/api/index?__p=/v2/data/pull&since=0&deviceId=dev-own1234&renew=1", OWNER)
    b = ask("/pull?since=0&deviceId=dev-own1234&renew=1", OWNER)
    check("through the live host's rewrite (vercel.json: /api/index?__p=...) the pull is answered the same, and not kept",
          a[0] == 200 and records(a[2]) == records(b[2]) and a[1].get("cache-control") == "no-store", (a[0], a[1].get("cache-control")))
    a = ask("/api/index?__p=/v2/data/roster")
    check("...and so is the roster", a[0] == 200 and a[2] == ask("/roster")[2] and a[1].get("cache-control") == "no-store", a[0])

    # ---- 4: GUARD ----
    for p in ("/v2/data/", "/v2/data/index.html", "/v2/data/app.js", "/v2/data/push", "/v2/data/agent/crew",
              "/v2/data/uploads/" + "0" * 32 + ".jpg", "/v2/data/pull/x", "/v2/data/v1/pull", "/v2/datapull?since=0"):
        st = ask(p, OWNER)[0]
        check("GUARD nothing else under /v2/data/ is answered: %s -> %d" % (p, st), st == 404, st)
    st, _, _ = ask("/v2/data/push", OWNER, method="POST", body={"records": []})
    check("GUARD a POST keeps its own path: /v2/data/push is not found", st == 404, st)
    st, _, _ = ask("/push", OWNER, method="POST", body={"records": [], "deviceId": "dev-own1234"})
    check("GUARD ...and /push still takes a POST", st == 200, st)
    st, h, body = ask("/pull?since=0&deviceId=dev-own1234", OWNER)
    check("GUARD the plain pull is answered as before (the old app's, and an open page of the build before)",
          st == 200 and records(body) and h.get("cache-control") == "no-store", (st, h.get("cache-control")))
    st, h, body = ask("/roster")
    check("GUARD the plain roster is answered as before, its headers unchanged", st == 200 and "cache-control" not in h, h.get("cache-control"))
    st = ask("/v1/pull?since=0&deviceId=dev-own1234", OWNER)[0]
    check("GUARD /v1/pull is still the protocol this server speaks", st == 200, st)
    st = ask("/v2/pull?since=0&deviceId=dev-own1234", OWNER)[0]
    check("GUARD /v2/pull, a protocol version it does not speak, is still not found", st == 404, st)
finally:
    srv.shutdown()

print("\n%d failed" % len(FAILS) if FAILS else "\nall ok")
sys.exit(1 if FAILS else 0)
