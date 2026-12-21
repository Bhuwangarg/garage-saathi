#!/usr/bin/env python3
"""A secret a request carries is compared as bytes: a header with a character outside ASCII is a 401, not a 500.

hmac.compare_digest raises on two str with anything outside ASCII in them, and a header holds whatever
its sender put there. M1 (server-bugs report of 17 Dec) compared /gps/ingest's token as bytes for that
reason; the same call on str was left at the other places a request's secret is checked, and V2 found
each answered 500 to such a header: the GPS provider's self-check (/gps/latest), the redPro collector
(/redpro/ingest), and the routes the collector or the scheduler start the AI jobs from (_ai_trigger_ok,
/ai/reviews and the rest). A signed-in session's token is checked the same way (user_for_token), so a
token naming a real login with a signature outside ASCII was a 500 on every signed-in route as well.

What must hold:
  - each machine's own token is let in, and a header with a character outside ASCII, one the same
    length as the token, a wrong one and none are each refused 401, never 500;
  - a session token with a signature outside ASCII is refused 401 on /pull and /push, and a real one
    is let in;
  - a session token with a NUL in its login id is refused 401 on /pull, /push and /v2/data/pull, and the
    id is never sent to the database (review of 18 Dec, F6): Postgres refuses a NUL in text, so it was a
    500 there. SQLite takes it, so the database here is one that refuses it as Postgres does;
  - each of those secrets is compared by hmac.compare_digest, which takes as long wherever two
    differ;
  - and so is the token Meta's webhook handshake echoes (GET /wa/webhook, hub.verify_token), which
    was compared with `==` (V2's report): its own token gets the challenge back, and a wrong one, one
    outside ASCII and none are each 403.

Runs a real server on loopback against a throwaway SQLite file, on a port the OS picks. Every token and
the PIN are made up for the run and never printed. No AI job runs: ANTHROPIC_API_KEY is unset, so a
job let in answers 501 before it calls anything.

    /usr/bin/python3 test_auth_nonascii.py
"""
import http.client
import json
import os
import sys
import tempfile
import threading
import time
import urllib.parse
import uuid

GPS = "gps-" + uuid.uuid4().hex
REDPRO = "redpro-" + uuid.uuid4().hex
CRON = "cron-" + uuid.uuid4().hex
WA = "wa-" + uuid.uuid4().hex
os.environ["DB_PATH"] = tempfile.mktemp(suffix=".db")
os.environ["GPS_INGEST_TOKEN"] = GPS
os.environ["REDPRO_INGEST_TOKEN"] = REDPRO
os.environ["AI_CRON_TOKEN"] = CRON
os.environ["WA_VERIFY_TOKEN"] = WA
os.environ.pop("ANTHROPIC_API_KEY", None)
os.environ.pop("ENABLE_DEMO_SEED", None)
for _k in ("DATABASE_URL", "TURSO_URL", "TURSO_DATABASE_URL"):
    os.environ.pop(_k, None)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import sync_server as S  # noqa: E402

FAILS = []
PORT = 0                            # set once the server is listening
AI_ROUTES = ("/ai/reviews", "/ai/digest", "/ai/coaching", "/ai/reports", "/ai/core", "/ai/gate", "/ai/names")


def check(label, cond, detail=""):
    print("  %s  %s" % ("ok " if cond else "FAIL", label))
    if not cond:
        if detail:
            print("        " + detail)
        FAILS.append(label)


def req(method, path, auth, body=None):
    """Send `auth` as the Authorization header byte for byte (str is sent as latin-1, as http.client
    does). (status, body text); (None, why) when the server closed the socket with no answer."""
    data = json.dumps(body if body is not None else {}).encode()
    conn = http.client.HTTPConnection("127.0.0.1", PORT, timeout=20)
    try:
        conn.putrequest(method, path)
        conn.putheader("Content-Type", "application/json")
        conn.putheader("Content-Length", str(len(data)))
        if auth is not None:
            conn.putheader("Authorization", auth)
        conn.endheaders(data)
        r = conn.getresponse()
        return r.status, r.read().decode("utf-8", "replace")
    except Exception as e:
        return None, repr(e)
    finally:
        conn.close()


class RefusesNul:
    """A connection that refuses a NUL in text, as Postgres does, and notes each statement that sent one."""

    def __init__(self, c, sent):
        self._c, self._sent = c, sent

    def execute(self, sql, params=()):
        if any(isinstance(p, str) and "\x00" in p for p in params or ()):
            self._sent.append(sql)
            raise ValueError("PostgreSQL text fields cannot contain NUL (0x00) bytes")
        return self._c.execute(sql, params)

    def __getattr__(self, name):
        return getattr(self._c, name)


def outside_ascii(token):
    """Four headers no token can match: the token with \\xe9 after it, \\xe9 in its first character's
    place (so the same length), half an emoji's UTF-8, and \\xe9 alone."""
    t = token.encode()
    return [("the token and a character outside ASCII", b"Bearer " + t + b"\xe9"),
            ("one the same length as the token", b"Bearer \xe9" + t[1:]),
            ("the bytes of half an emoji", b"Bearer " + t[:-3] + b"\xed\xa0\xbd"),
            ("one character outside ASCII alone", b"Bearer \xe9")]


def main():
    global PORT
    from http.server import ThreadingHTTPServer
    S.bootstrap()
    srv = ThreadingHTTPServer(("127.0.0.1", 0), S.Handler)
    PORT = srv.server_address[1]
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    pin = S.random_pin()
    owner = S.create_user("Header Owner", "owner", pin)
    session = S.do_login(owner["id"], pin)["token"]

    seen = []
    real = S.hmac.compare_digest

    def spy(a, b):
        seen.append((a, b))
        return real(a, b)

    def compared(sent):
        return any((x.decode("utf-8", "replace") if isinstance(x, bytes) else str(x)) == sent
                   for p in seen for x in p)

    st, text = req("POST", "/gps/ingest", "Bearer " + GPS, {"events": [{
        "vehicleReg": "RJ14 GP 0001", "lat": 26.91, "lng": 75.79, "speedKph": 0, "timestamp": "2026-12-18T10:00:00Z"}]})
    check("the provider posts a position to read back (%s)" % st, st == 200, text[:160])

    S.hmac.compare_digest = spy
    try:
        routes = [("the GPS provider's self-check", "GET", "/gps/latest?reg=RJ14GP0001", GPS, None),
                  ("the redPro collector", "POST", "/redpro/ingest", REDPRO, {"kind": "reviews", "rows": []})]
        for name, method, path, token, body in routes:
            print("%s, %s %s" % (name[0].upper() + name[1:], method, path.split("?")[0]))
            st, text = req(method, path, "Bearer " + token, body)
            check("its own token is let in (%s)" % st, st == 200, text[:160])
            for what, auth in outside_ascii(token):
                st, text = req(method, path, auth, body)
                check("%s is 401, not a crash (%s)" % (what, st), st == 401, text[:160])
            wrong = "Bearer " + token[:-1] + ("0" if token[-1] != "0" else "1")
            seen.clear()
            st, text = req(method, path, wrong, body)
            check("a token wrong in its last character is 401 (%s)" % st, st == 401, text[:160])
            check("  ...and it was compared by hmac.compare_digest", compared(wrong),
                  "compare_digest saw %d calls, none with the token sent" % len(seen))
            st, text = req(method, path, None, body)
            check("no token is 401 (%s)" % st, st == 401, text[:160])

        print("\nThe AI jobs, started by the collector or the scheduler")
        check("the collector's token and the scheduler's each start them (_ai_trigger_ok)",
              S._ai_trigger_ok("Bearer " + REDPRO) is True and S._ai_trigger_ok("Bearer " + CRON) is True)
        for token in (REDPRO, CRON):
            st, text = req("POST", "/ai/reviews", "Bearer " + token)
            check("/ai/reviews lets a token in: answered %s, the job's own answer with no key set" % st,
                  st == 501, text[:160])
        for path in AI_ROUTES:
            bad = [(st, what) for what, auth in outside_ascii(CRON) + outside_ascii(REDPRO)
                   for st, _ in [req("POST", path, auth)] if st != 401]
            check("%s: every header outside ASCII is 401, not a crash" % path, not bad, "answered %r" % bad)
        wrong = "Bearer " + CRON[:-1] + ("0" if CRON[-1] != "0" else "1")
        seen.clear()
        st, text = req("POST", "/ai/digest", wrong)
        check("a scheduler token wrong in its last character is 401 (%s)" % st, st == 401, text[:160])
        check("  ...and it was compared by hmac.compare_digest", compared(wrong),
              "compare_digest saw %d calls, none with the token sent" % len(seen))

        print("\nA signed-in session's token")
        uid, exp, sig = session.split(".")
        for path, method in (("/pull?since=0", "GET"), ("/push", "POST")):
            body = {"records": []} if method == "POST" else None
            st, text = req(method, path, "Bearer " + session, body)
            check("%s %s: the real token is let in (%s)" % (method, path.split("?")[0], st), st == 200, text[:160])
            for what, forged in (
                    ("a signature outside ASCII", ("Bearer %s.%s." % (uid, exp)).encode() + b"\xe9" * len(sig)),
                    ("the real signature with a character outside ASCII after it",
                     ("Bearer " + session).encode() + b"\xe9")):
                st, text = req(method, path, forged, body)
                check("  ...one naming the same login, with %s, is 401, not a crash (%s)" % (what, st), st == 401,
                      text[:160])
        forged = "%s.%s.%s" % (uid, exp, sig[:-1] + ("0" if sig[-1] != "0" else "1"))
        seen.clear()
        st, text = req("GET", "/pull?since=0", "Bearer " + forged)
        check("a signature wrong in its last character is 401 (%s)" % st, st == 401, text[:160])
        check("  ...and it was compared by hmac.compare_digest", compared(forged.split(".")[2]),
              "compare_digest saw %d calls, none with the signature sent" % len(seen))
        nul = ("Bearer %s\x00.%s.%s" % (uid, exp, sig)).encode()
        sent = []
        real_db = S.db
        S.db = lambda: RefusesNul(real_db(), sent)
        try:
            for path, method in (("/pull?since=0", "GET"), ("/push", "POST"), ("/v2/data/pull?since=0", "GET")):
                st, text = req(method, path, nul, {"records": []} if method == "POST" else None)
                check("%s %s: one with a NUL in its login id is 401, not a crash (%s)"
                      % (method, path.split("?")[0], st), st == 401, text[:160])
        finally:
            S.db = real_db
        check("  ...and the id was never sent to the database", not sent, "%d statements carried it" % len(sent))

        print("\nMeta's webhook handshake, GET /wa/webhook")

        def handshake(token):
            q = {"hub.mode": "subscribe", "hub.challenge": "1158201444"}
            if token is not None:
                q["hub.verify_token"] = token
            return req("GET", "/wa/webhook?" + urllib.parse.urlencode(q), None)
        st, text = handshake(WA)
        check("its own token gets the challenge back (%s)" % st, st == 200 and text == "1158201444", text[:160])
        wrong = WA[:-1] + ("0" if WA[-1] != "0" else "1")
        seen.clear()
        st, text = handshake(wrong)
        check("a token wrong in its last character is 403 (%s)" % st, st == 403, text[:160])
        check("  ...and it was compared by hmac.compare_digest, not ==", compared(wrong),
              "compare_digest saw %d calls, none with the token sent" % len(seen))
        for what, token in (("the token and a character outside ASCII", WA + "\u00e9"),
                            ("one the same length as the token", "\u00e9" + WA[1:]), ("none", None)):
            st, text = handshake(token)
            check("%s is 403 (%s)" % (what, st), st == 403, text[:160])
    finally:
        S.hmac.compare_digest = real
        srv.shutdown()
        time.sleep(0.05)

    print("\nRESULT: " + ("ALL PASS" if not FAILS else "%d FAILED -> %s" % (len(FAILS), FAILS)))
    return 1 if FAILS else 0


if __name__ == "__main__":
    sys.exit(main())
