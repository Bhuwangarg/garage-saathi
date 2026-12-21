#!/usr/bin/env python3
"""A PIN with half an emoji in it is a wrong PIN: answered 401 and counted toward the lockout like any other.

JSON can carry half of a surrogate pair ("\\ud83d"), and Python reads it as a str that cannot be
encoded to UTF-8. /auth/login hashed the PIN it was sent with str.encode(), so such a PIN for a login
that exists raised UnicodeEncodeError in hash_pin and was answered 500 (V2's report, probe-confirmed).
The attempt had already been counted, so the lockout held, but a phone takes a 500 as "try again", and
the answer said nothing a wrong PIN says.

What must hold:
  - each such attempt is answered exactly as a wrong PIN is: 401, "invalid PIN", known;
  - it counts toward the lockout exactly as a wrong PIN does: after MAX_FAILS of them the next
    attempt, the right PIN included, waits, as it does after MAX_FAILS wrong PINs;
  - the right PIN after one such attempt still signs in, and one for a login that does not exist is
    answered as before.

Runs a real server on loopback against a throwaway SQLite file, on a port the OS picks. Every PIN is
made up for the run and never printed.

    /usr/bin/python3 test_login_halfpin.py
"""
import http.client
import json
import os
import sys
import tempfile
import threading
import time

os.environ["DB_PATH"] = tempfile.mktemp(suffix=".db")
os.environ.pop("ENABLE_DEMO_SEED", None)
for _k in ("DATABASE_URL", "TURSO_URL", "TURSO_DATABASE_URL", "MAX_LOGIN_FAILS", "MAX_IP_FAILS", "LOGIN_LOCK_SEC"):
    os.environ.pop(_k, None)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import sync_server as S  # noqa: E402

FAILS = []
PORT = 0                            # set once the server is listening
PINS = {}


def check(label, cond, detail=""):
    print("  %s  %s" % ("ok " if cond else "FAIL", label))
    if not cond:
        if detail:
            print("        " + detail)
        FAILS.append(label)


def login(uid, pin):
    """POST /auth/login. json.dumps writes half a surrogate pair as the escape \\ud83d, which is how a
    browser's JSON.stringify sends one. (status, parsed body or text)."""
    body = json.dumps({"userId": uid, "pin": pin}).encode()
    conn = http.client.HTTPConnection("127.0.0.1", PORT, timeout=20)
    try:
        conn.request("POST", "/auth/login", body, {"Content-Type": "application/json"})
        r = conn.getresponse()
        text = r.read().decode("utf-8", "replace")
        try:
            return r.status, json.loads(text)
        except ValueError:
            return r.status, text
    except Exception as e:
        return None, repr(e)
    finally:
        conn.close()


def make(name):
    pin = S.random_pin()
    u = S.create_user(name, "mechanic", pin)
    PINS[u["id"]] = pin
    return u["id"]


def wrong_pin(uid):
    right = PINS[uid]
    return right[:-1] + ("0" if right[-1] != "0" else "1")


def half(uid):
    """The first three digits of the right PIN, then half an emoji."""
    return PINS[uid][:3] + "\ud83d"


def main():
    global PORT
    from http.server import ThreadingHTTPServer
    S.bootstrap()
    srv = ThreadingHTTPServer(("127.0.0.1", 0), S.Handler)
    PORT = srv.server_address[1]
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    plain, odd, back = make("Plain Wrong"), make("Half Emoji"), make("Comes Back")

    try:
        print("Answered as a wrong PIN is")
        st_w, body_w = login(plain, wrong_pin(plain))
        st_h, body_h = login(odd, half(odd))
        check("a wrong PIN: %s %r" % (st_w, body_w), st_w == 401 and body_w == {"error": "invalid PIN", "known": True})
        check("a PIN with half an emoji: answered the same (%s)" % st_h, (st_h, body_h) == (st_w, body_w),
              "got %s %r" % (st_h, body_h))
        for what, pin in (("half an emoji alone", "\ud83d"), ("four second halves", "\udc00" * 4),
                          ("two first halves after two digits", "12\ud83d\ud83d")):
            st, body = login(odd, pin)
            check("  ...and %s: the same (%s)" % (what, st), (st, body) == (st_w, body_w), "got %s %r" % (st, body))
        # Each login above has now spent: `plain` 1 attempt, `odd` 4.

        print("\nCounted toward the lockout as a wrong PIN is")
        answers_w = [login(plain, wrong_pin(plain))[0] for _ in range(S.MAX_FAILS - 1)]
        answers_h = [login(odd, half(odd))[0] for _ in range(S.MAX_FAILS - 4)]
        check("%d wrong PINs in all are each answered 401" % S.MAX_FAILS, answers_w == [401] * (S.MAX_FAILS - 1),
              "answered %r" % answers_w)
        check("%d PINs with half an emoji in all are each answered 401" % S.MAX_FAILS,
              answers_h == [401] * (S.MAX_FAILS - 4), "answered %r" % answers_h)
        st_w, body_w = login(plain, PINS[plain])
        st_h, body_h = login(odd, PINS[odd])
        check("after them, the right PIN waits, after wrong PINs (%s)" % st_w, st_w == 429, "%r" % (body_w,))
        check("  ...and after PINs with half an emoji, the same (%s)" % st_h,
              st_h == 429 and isinstance(body_h, dict) and body_h.get("error") == "too many attempts",
              "%r" % (body_h,))

        print("\nNothing else changes")
        st, body = login(back, half(back))
        check("one PIN with half an emoji (%s)..." % st, st == 401, "%r" % (body,))
        st, body = login(back, PINS[back])
        check("  ...and then the right PIN signs in (%s)" % st,
              st == 200 and isinstance(body, dict) and bool(body.get("token")), "%r" % ((body or {}).keys()
                                                                                       if isinstance(body, dict) else body,))
        st, body = login(back, PINS[back] + "\ud83d")
        check("the right PIN with half an emoji after it is a wrong PIN (%s)" % st,
              st == 401 and body == {"error": "invalid PIN", "known": True}, "%r" % (body,))
        st, body = login("u-nobody", "12\ud83d")
        check("for a login that does not exist it is answered as before (%s %r)" % (st, body),
              st == 401 and body == {"error": "invalid PIN", "known": False})
    finally:
        srv.shutdown()
        time.sleep(0.05)

    print("\nRESULT: " + ("ALL PASS" if not FAILS else "%d FAILED -> %s" % (len(FAILS), FAILS)))
    return 1 if FAILS else 0


if __name__ == "__main__":
    sys.exit(main())
