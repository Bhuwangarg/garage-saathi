"""A session that is being used is renewed before it runs out -- and nothing else is.

Audit A2 (22 Nov 2026): a session lasted SESSION_TTL (12 h) from its sign-in with
no renewal at all, so it died under whoever had the app open across a working day,
and the app then drew "No signal" for ever. /pull now hands back a fresh token when
the one it was called with is close to its end. This holds what that may and may not
do:

1. A token with plenty of time left gets nothing back: the renewal is not a second
   way to mint sessions on every poll.
2. A token close to its end gets a fresh one, for the same person, that runs a full
   SESSION_TTL from now -- and the fresh one works.
3. An expired token is refused (401). Renewal never brings a dead session back.
4. A PIN change still ends every session issued under the old PIN, renewal or not:
   the old token is refused and nothing is renewed.
5. A login that has been turned off gets nothing either.

    /usr/bin/python3 test_session_renew.py
"""
import json
import os
import secrets
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request

os.environ["DB_PATH"] = tempfile.mktemp(suffix=".db")
os.environ["ENABLE_DEMO_SEED"] = "1"
for _k in ("DATABASE_URL", "TURSO_URL", "TURSO_DATABASE_URL", "SESSION_TTL_SEC", "SESSION_RENEW_BELOW_SEC"):
    os.environ.pop(_k, None)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import sync_server as S  # noqa: E402

PORT = int(os.environ.get("RENEW_PORT", "8797"))
FAILS = []


def check(label, cond):
    print("  %s  %s" % ("ok " if cond else "FAIL", label))
    if not cond:
        FAILS.append(label)


def pull(token, renew=True):
    # `renew=1` is how the new app asks for a fresh session (round 2); the old app never asks, and never reads one.
    req = urllib.request.Request("http://127.0.0.1:%d/pull?since=0&deviceId=renew-test%s" % (PORT, "&renew=1" if renew else ""))
    if token:
        req.add_header("Authorization", "Bearer " + token)
    try:
        with urllib.request.urlopen(req, timeout=10) as r:
            return r.status, json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"{}")


def salt(uid):
    c = S.db()
    row = c.execute("SELECT salt FROM users WHERE id=?", (uid,)).fetchone()
    c.close()
    return row[0]


def token_with(uid, seconds_left):
    """A correctly signed token for `uid` that runs out `seconds_left` from now."""
    exp = int(time.time()) + int(seconds_left)
    return "%s.%d.%s" % (uid, exp, S._token_sig(uid, exp, salt(uid)))


def exp_of(token):
    return int(token.split(".")[1])


def main():
    from http.server import ThreadingHTTPServer
    S.bootstrap()
    srv = ThreadingHTTPServer(("127.0.0.1", PORT), S.Handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    time.sleep(0.3)

    check("the renewal window is the last 2 h of a 12 h session by default",
          S.SESSION_TTL == 12 * 3600 and getattr(S, "SESSION_RENEW_BELOW", None) == 2 * 3600)

    print("1 - plenty of time left: nothing back")
    st, body = pull(S._make_token("u-owner", salt("u-owner")))
    check("a fresh session pulls", st == 200)
    check("...and is not handed another one", "token" not in body)

    print("2 - close to its end: a fresh one, for the same person, that works")
    near = token_with("u-owner", 3600)
    st, body = pull(near)
    fresh = body.get("token") if st == 200 else None
    check("a session with 1 h left pulls", st == 200)
    check("...and gets a fresh token back", isinstance(fresh, str) and fresh.count(".") == 2)
    if fresh:
        check("...for the same person", fresh.split(".")[0] == "u-owner")
        check("...running a full session from now", exp_of(fresh) >= int(time.time()) + S.SESSION_TTL - 60)
        check("...which the server accepts", (S.user_for_token(fresh) or {}).get("id") == "u-owner")
        st2, body2 = pull(fresh)
        check("...and which pulls, without being renewed again", st2 == 200 and "token" not in body2)

    print("3 - expired: refused, never revived")
    st, body = pull(token_with("u-owner", -60))
    check("an expired session is refused with 401", st == 401)
    check("...and is handed nothing", "token" not in body)

    print("4 - a PIN change ends the session, renewal or not")
    near_sup = token_with("u-sup", 3600)
    check("the supervisor's near-expiry session works before the change", pull(near_sup)[0] == 200)
    # A PIN made up here and never written down: the database is a temp file.
    new_pin = "%04d" % (1000 + secrets.randbelow(9000))
    check("set_pin succeeds", S.set_pin("u-sup", new_pin))
    st, body = pull(near_sup)
    check("after the PIN change the old session is refused", st == 401 and "token" not in body)

    print("6 - the old app's pull, which never asks and never reads a fresh session, costs no lookup")
    # The hand-over's residual (24 Nov 2026): in the last 2 h of every old-app session, each /pull ran renewed_token's
    # extra db() and SELECT salt, and the old app threw the answer away. Renewal is now only for a pull that asks.
    calls = []
    real = S.renewed_token
    S.renewed_token = lambda tok: calls.append(tok) or real(tok)
    try:
        st, body = pull(token_with("u-owner", 3600), renew=False)
    finally:
        S.renewed_token = real
    check("an old-app pull close to its end pulls", st == 200)
    check("...is handed no fresh session", "token" not in body)
    check("...and the server did not look the account up for one", calls == [])

    print("5 - a login that has been turned off gets nothing")
    near_store = token_with("u-store", 3600)
    c = S.db()
    c.execute("INSERT INTO disabledlogins(id) VALUES(?)", ("u-store",))
    c.commit()
    c.close()
    st, body = pull(near_store)
    check("a turned-off login is refused and handed nothing", st == 401 and "token" not in body)
    check("renewed_token itself refuses it",
          hasattr(S, "renewed_token") and S.renewed_token(near_store) is None)

    srv.shutdown()
    try:
        os.remove(os.environ["DB_PATH"])
    except OSError:
        pass
    print()
    if FAILS:
        print("%d FAILED" % len(FAILS))
        sys.exit(1)
    print("all ok")


if __name__ == "__main__":
    main()
