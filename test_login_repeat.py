#!/usr/bin/env python3
"""A new login asked for again, because the answer was lost, is the login already made and not a second one.

POST /auth/users made a login for every request it was sent. On a bad line the server made one, its answer never
arrived, the new-login sheet said "Not saved. Try again.", and the second press made a second login of the same
name (22 Dec 2026). The sheet now sends a random key with the form, the same one for as long as the form is about
the same login, and the server works the login's id out of it, so the same request names the login it has made.

What must hold:
  - asked for again, there is one login and one roster record, and the PIN typed last is the one that works;
  - asked for again with the same PIN, nothing changes at all: whoever has signed in with it stays signed in;
  - the same key from somebody else, or for another name or another role, is another login;
  - asked for eight times at once, there is one;
  - a repeat the server refuses (the PIN, the role, whose turn it is) leaves the login as it was;
  - a login the owner has deleted since does not come back: 409, and nothing is made;
  - a key that is not one is a 400, and nothing is made;
  - without a key (the first app and v2's screens, which stay in use) every request makes a login, as before.

Runs the real server on loopback against a throwaway SQLite file. test_pg_live.py asks two containers at once on
Postgres. The PINs are drawn here and never printed.

    /usr/bin/python3 test_login_repeat.py
"""
import json
import os
import re
import secrets
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request

os.environ["DB_PATH"] = tempfile.mktemp(suffix=".db")
os.environ.pop("ENABLE_DEMO_SEED", None)
for _k in ("DATABASE_URL", "TURSO_URL", "TURSO_DATABASE_URL"):
    os.environ.pop(_k, None)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import sync_server as S  # noqa: E402

PORT = int(os.environ.get("LOGINREPEAT_PORT", "8798"))
FAILS = []


def check(label, cond, detail=""):
    print("  %s  %s" % ("ok " if cond else "FAIL", label))
    if not cond:
        if detail:
            print("        " + detail)
        FAILS.append(label)


def ask(path, body, token=None):
    """(status, the answer). An answer that holds a PIN or a hash would be a finding of its own: see `quiet`."""
    req = urllib.request.Request("http://127.0.0.1:%d%s" % (PORT, path), data=json.dumps(body).encode(), method="POST")
    req.add_header("Content-Type", "application/json")
    if token:
        req.add_header("Authorization", "Bearer " + token)
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            return r.status, json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"{}")


def sql(q, *a):
    c = S.db()
    try:
        return c.execute(q, a).fetchall()
    finally:
        c.close()


def named(name):
    """The logins of that name, and the roster records of that name that are not deleted."""
    recs = [json.loads(r[0]) for r in sql("SELECT data FROM records WHERE store='users'")]
    return ([r[0] for r in sql("SELECT id FROM users WHERE name=?", name)],
            [r["id"] for r in recs if r.get("name") == name and not r.get("_deleted")])


def two_pins():
    """Two different PINs no rule refuses."""
    a = S.random_pin()
    b = a
    while b == a:
        b = S.random_pin()
    return a, b


def signs_in(uid, pin):
    st, r = ask("/auth/login", {"userId": uid, "pin": pin})
    return r.get("token") if st == 200 else None


def works(token):
    req = urllib.request.Request("http://127.0.0.1:%d/pull?since=0&deviceId=repeat-test" % PORT)
    req.add_header("Authorization", "Bearer " + token)
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            return r.status == 200
    except urllib.error.HTTPError:
        return False


def key():
    return secrets.token_hex(16)


def max_rev():
    return sql("SELECT COALESCE(MAX(rev),0) FROM records")[0][0]


def main():
    from http.server import ThreadingHTTPServer
    S.bootstrap()
    srv = ThreadingHTTPServer(("127.0.0.1", PORT), S.Handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    time.sleep(0.2)

    boss_pin, sup_pin, sup2_pin = S.random_pin(), S.random_pin(), S.random_pin()
    boss = S.create_user("Test Owner", "owner", boss_pin)["id"]
    sup = S.create_user("Test Supervisor", "supervisor", sup_pin)["id"]
    sup2 = S.create_user("Test Supervisor Two", "supervisor", sup2_pin)["id"]
    owner, sup_t, sup2_t = signs_in(boss, boss_pin), signs_in(sup, sup_pin), signs_in(sup2, sup2_pin)

    print("Asked for again")
    p1, p2 = two_pins()
    k = key()
    form = {"name": "Repeat One", "role": "store", "pin": p1, "key": k}
    st, r = ask("/auth/users", form, owner)
    uid = (r.get("user") or {}).get("id")
    check("a login asked for with a key is made", st == 200 and named("Repeat One") == ([uid], [uid]),
          "%s, %d login(s)" % (st, len(named("Repeat One")[0])))
    check("  ...and is answered as every new login is: its id, name and role and nothing else",
          r == {"user": {"id": uid, "name": "Repeat One", "role": "store"}}, "keys %s" % sorted((r.get("user") or r)))
    session = signs_in(uid, p1)
    check("  ...and its PIN signs in", bool(session))
    rev = max_rev()
    st, again = ask("/auth/users", form, owner)
    logins, roster = named("Repeat One")
    check("the same request again is answered with the same login", st == 200 and again == r, "%s, id %s" % (
        st, "the same" if (again.get("user") or {}).get("id") == uid else "another"))
    check("  ...and there is still one login and one roster record", len(logins) == 1 and len(roster) == 1,
          "%d login(s), %d record(s)" % (len(logins), len(roster)))
    check("  ...and nothing was written for it", max_rev() == rev)
    check("  ...and whoever has signed in with that PIN is still signed in", works(session))
    st, again = ask("/auth/users", dict(form, pin=p2), owner)
    check("again with another PIN is the same login", st == 200 and again == r and len(named("Repeat One")[0]) == 1)
    check("  ...the PIN typed last signs in", bool(signs_in(uid, p2)))
    check("  ...and the one typed first no longer does", not signs_in(uid, p1))

    print("Not a repeat")
    st, other = ask("/auth/users", dict(form, name="Repeat Two"), owner)
    check("another name with the same key is another login", st == 200 and other["user"]["id"] != uid)
    st, other = ask("/auth/users", dict(form, role="mechanic"), owner)
    check("another role with the same key is another login", st == 200 and other["user"]["id"] != uid
          and other["user"]["role"] == "mechanic")
    st, other = ask("/auth/users", dict(form, pin=S.random_pin()), sup_t)
    check("the same form and key from somebody else is another login", st == 200 and other["user"]["id"] != uid)
    check("  ...and the first person's login keeps its PIN", bool(signs_in(uid, p2)))
    st, other = ask("/auth/users", dict(form, key=key()), owner)
    check("another key is another login, of the same name and role", st == 200 and other["user"]["id"] != uid)

    print("Without a key, as the first app and v2's screens ask")
    ids = [ask("/auth/users", {"name": "No Key", "role": "store", "pin": p1}, owner)[1]["user"]["id"] for _ in range(2)]
    check("every request makes a login", len(set(ids)) == 2 and len(named("No Key")[0]) == 2)
    check("  ...with the id it always had", all(re.fullmatch(r"u-[0-9a-f]{6}", i) for i in ids), "%s" % ids)
    st, r = ask("/auth/users", {"name": "Null Key", "role": "store", "pin": p1, "key": None}, owner)
    check("a key of null is no key", st == 200 and re.fullmatch(r"u-[0-9a-f]{6}", r["user"]["id"]))

    print("Asked for eight times at once")
    # The look for the login and the making of it are one step or they are not: a PIN's hash is made to take a moment,
    # so eight requests that each looked first and wrote after would all be between the two.
    real_hash = S.hash_pin
    S.hash_pin = lambda salt, pin: (time.sleep(0.02), real_hash(salt, pin))[1]
    try:
        k, go, got = key(), threading.Barrier(8), []

        def press():
            go.wait()
            got.append(ask("/auth/users", {"name": "At Once", "role": "mechanic", "pin": p1, "key": k}, owner))
        ths = [threading.Thread(target=press) for _ in range(8)]
        [t.start() for t in ths]
        [t.join() for t in ths]
    finally:
        S.hash_pin = real_hash
    check("all eight are answered with the same login", len({json.dumps(b, sort_keys=True) for _s, b in got}) == 1
          and [s for s, _b in got] == [200] * 8, "answers %s" % sorted(s for s, _b in got))
    check("  ...and there is one", [len(x) for x in named("At Once")] == [1, 1], "%s" % [len(x) for x in named("At Once")])

    print("A repeat that is refused")
    k = key()
    crew = {"name": "Repeat Crew", "role": "driver", "pin": p1, "key": k}
    st, r = ask("/auth/users", crew, sup_t)
    cid = r["user"]["id"]
    st, _ = ask("/auth/users", dict(crew, pin=S.CREW_DEFAULT_PIN), sup_t)
    check("with a PIN that may not be used is refused, 400", st == 400, "%s" % st)
    check("  ...and the login keeps the PIN it has", bool(signs_in(cid, p1)))
    st, _ = ask("/auth/users", {"name": "Fake Owner", "role": "owner", "pin": p1, "key": key()}, sup_t)
    check("a key makes nothing of what the role may not make, 403", st == 403 and not named("Fake Owner")[0], "%s" % st)
    st, _ = ask("/auth/users", crew)
    check("and nobody is answered without signing in, 401", st == 401, "%s" % st)

    print("Deleted since")
    k = key()
    gone = {"name": "Repeat Gone", "role": "mechanic", "pin": p1, "key": k}
    gid = ask("/auth/users", gone, sup2_t)[1]["user"]["id"]
    st, _ = ask("/auth/users/delete", {"id": gid}, owner)
    check("the owner deletes a login a supervisor's request has made", st == 200 and named("Repeat Gone") == ([], []))
    st, r = ask("/auth/users", gone, sup2_t)
    check("the supervisor's request again does not bring it back: 409, with words", st == 409 and r.get("error"), "%s" % st)
    check("  ...and makes nothing", named("Repeat Gone") == ([], []), "%s" % [len(x) for x in named("Repeat Gone")])
    st, r = ask("/auth/users", dict(gone, key=key()), sup2_t)
    check("asked for anew, with a key of its own, it is made", st == 200 and r["user"]["id"] != gid)

    print("A key that is none")
    for what, bad in (("a number", 1234567890123456), ("a list", ["a" * 20]), ("empty", ""), ("too short to be random", "a" * 15),
                      ("too long", "a" * 65), ("with a NUL in it", "a" * 20 + "\x00"), ("half an emoji", "a" * 20 + "\ud83d")):
        st, r = ask("/auth/users", {"name": "Bad Key", "role": "store", "pin": p1, "key": bad}, owner)
        check("%s: 400, and nothing is made" % what, st == 400 and r.get("error") and not named("Bad Key")[0], "%s" % st)

    srv.shutdown()
    print("\nRESULT: " + ("ALL PASS" if not FAILS else "%d FAILED -> %s" % (len(FAILS), FAILS)))
    sys.exit(1 if FAILS else 0)


if __name__ == "__main__":
    main()
