#!/usr/bin/env python3
"""A restore through /admin/import refuses a record whose data is not an object, as /push does.

own_row_ok and member_row_ok (v2_perms), the per-record backstop on what each login is sent, let a
record whose data is not an object through: they have no field to read, so they answer yes (V2's
report). /push already refused such a record, but only inside the checks it runs for a signed-in
sender, and /admin/import calls push() with no sender, so the provenance in a backup is written
through unchanged. A list, a string, a number, null or true was stored as sent, and pulled by every
login that reads the store and is not narrowed by the SQL in front of the backstop. The import is
the owner's, behind a secret only the host holds, so this is not a way in for anyone else; it is a
way for a bad backup to put rows on every phone that no screen can read.

What must hold:
  - each such record in an import is refused by name, "record data must be an object", and is not
    stored; the rest of the import lands;
  - nothing the owner then pulls has data that is not an object;
  - /push refuses such a record as before, with the same reason.

Runs a real server on loopback against a throwaway SQLite file, on a port the OS picks. The import
token and the PIN are made up for the run and never printed.

    /usr/bin/python3 test_import_shape.py
"""
import json
import os
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request
import uuid

IMPORT = "import-" + uuid.uuid4().hex
os.environ["DB_PATH"] = tempfile.mktemp(suffix=".db")
os.environ["IMPORT_TOKEN"] = IMPORT
os.environ.pop("ENABLE_DEMO_SEED", None)
for _k in ("DATABASE_URL", "TURSO_URL", "TURSO_DATABASE_URL"):
    os.environ.pop(_k, None)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import sync_server as S  # noqa: E402

FAILS = []
BASE = ""                          # set once the server is listening
NOT_OBJECTS = (("a list", [1, 2]), ("text", "x"), ("a number", 5), ("null", None), ("true", True))


def check(label, cond, detail=""):
    print("  %s  %s" % ("ok " if cond else "FAIL", label))
    if not cond:
        if detail:
            print("        " + detail)
        FAILS.append(label)


def post(path, body, headers):
    r = urllib.request.Request(BASE + path, data=json.dumps(body).encode(), method="POST",
                               headers=dict(headers, **{"Content-Type": "application/json"}))
    try:
        with urllib.request.urlopen(r, timeout=20) as resp:
            return resp.status, json.loads(resp.read() or b"null")
    except urllib.error.HTTPError as e:
        text = e.read()
        try:
            return e.code, json.loads(text)
        except ValueError:
            return e.code, text


def stored(store, rid):
    c = S.db()
    try:
        row = c.execute("SELECT data FROM records WHERE store=? AND id=?", (store, rid)).fetchone()
    finally:
        c.close()
    return row


def main():
    global BASE
    from http.server import ThreadingHTTPServer
    S.bootstrap()
    srv = ThreadingHTTPServer(("127.0.0.1", 0), S.Handler)
    BASE = "http://127.0.0.1:%d" % srv.server_address[1]
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    pin = S.random_pin()
    owner = S.create_user("Import Owner", "owner", pin)
    auth = {"Authorization": "Bearer " + S.do_login(owner["id"], pin)["token"]}
    now = S.now_ms()

    try:
        print("A restore with records whose data is not an object, beside a good one")
        good = {"store": "drivers", "id": "crew-good", "updatedAt": now,
                "data": {"id": "crew-good", "name": "Good Record", "status": "active", "_by": "u-old", "_byRole": "owner"}}
        bad = [{"store": st, "id": "nd-%s-%d" % (st, n), "updatedAt": now, "data": d}
               for st in ("drivers", "buses") for n, (_, d) in enumerate(NOT_OBJECTS)]
        st, res = post("/admin/import", {"records": [good] + bad, "force": True},
                       dict(auth, **{"X-Import-Token": IMPORT}))
        check("answered 200 (%s)" % st, st == 200, "%r" % (res,))
        res = res if isinstance(res, dict) else {}
        check("the good record lands, and only it", res.get("applied") == 1, "%r" % (res,))
        why = {(x.get("store"), x.get("id")): x.get("reason") for x in res.get("refused") or []}
        for r, (what, _) in zip(bad, NOT_OBJECTS * 2):
            check("%s: %s for data is refused by name, as /push refuses it" % (r["store"], what),
                  why.get((r["store"], r["id"])) == "record data must be an object", "refused %r" % (why,))
        check("  ...and none of them is stored", not any(stored(r["store"], r["id"]) for r in bad),
              "stored %r" % [r["id"] for r in bad if stored(r["store"], r["id"])])
        check("the good one keeps the provenance it was restored with",
              json.loads((stored("drivers", "crew-good") or ["{}"])[0]).get("_by") == "u-old")

        print("\nWhat the owner is then sent")
        since, sent = 0, []
        for _ in range(100):
            page = S.pull(since, actor=dict(owner))
            sent += page["records"]
            since = page["maxRev"]
            if not page["more"]:
                break
        odd = [(r["store"], r["id"]) for r in sent if not isinstance(r.get("data"), dict)]
        check("every record's data is an object (%d sent)" % len(sent), not odd, "not objects: %r" % odd)

        print("\n/push, as before")
        st, res = post("/push", {"records": [{"store": "drivers", "id": "nd-push", "updatedAt": now, "data": [1]}]},
                       auth)
        check("a record whose data is a list is refused, with the same reason (%s)" % st,
              st == 403 and [x.get("reason") for x in (res or {}).get("refused") or []]
              == ["record data must be an object"], "%r" % (res,))
    finally:
        srv.shutdown()
        time.sleep(0.05)

    print("\nRESULT: " + ("ALL PASS" if not FAILS else "%d FAILED -> %s" % (len(FAILS), FAILS)))
    return 1 if FAILS else 0


if __name__ == "__main__":
    sys.exit(main())
