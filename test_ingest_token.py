#!/usr/bin/env python3
"""The GPS provider's token is compared in constant time, and a header no token can match is a 401.

The server-bugs report of 17 Dec, M1. /gps/ingest is where the GPS provider writes positions with a
shared secret, and it compared that secret with `!=`, which stops at the first character that
differs: how long a refusal takes says how much of a guess was right. The server's other token
checks use hmac.compare_digest. That one raises on two str with anything outside ASCII in them, and
a header holds whatever its sender put there, so a header that reached it as text would be answered
500 instead of 401.

What must hold:
  - the provider's token is let in; a wrong one, a short one, none, and one with a character
    outside ASCII are each answered 401;
  - the token is compared by hmac.compare_digest.

Runs a real server on loopback against a throwaway SQLite file, on a port the OS picks. The token is
made up for the run.

    /usr/bin/python3 test_ingest_token.py
"""
import http.client
import json
import os
import sys
import tempfile
import threading
import uuid

TOKEN = "test-" + uuid.uuid4().hex
os.environ["DB_PATH"] = tempfile.mktemp(suffix=".db")
os.environ["GPS_INGEST_TOKEN"] = TOKEN
os.environ.pop("ENABLE_DEMO_SEED", None)
for _k in ("DATABASE_URL", "TURSO_URL", "TURSO_DATABASE_URL"):
    os.environ.pop(_k, None)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import sync_server as S  # noqa: E402

FAILS = []
PORT = 0                            # set once the server is listening


def check(label, cond, detail=""):
    print("  %s  %s" % ("ok " if cond else "FAIL", label))
    if not cond:
        if detail:
            print("        " + detail)
        FAILS.append(label)


def ingest(auth):
    """POST an empty batch to /gps/ingest with this Authorization header, sent byte for byte.
    (status, body text); (None, why) when the server closed the socket with no answer."""
    body = json.dumps({"events": []}).encode()
    conn = http.client.HTTPConnection("127.0.0.1", PORT, timeout=20)
    try:
        conn.putrequest("POST", "/gps/ingest")
        conn.putheader("Content-Type", "application/json")
        conn.putheader("Content-Length", str(len(body)))
        if auth is not None:
            conn.putheader("Authorization", auth)
        conn.endheaders(body)
        r = conn.getresponse()
        return r.status, r.read().decode("utf-8", "replace")
    except Exception as e:
        return None, repr(e)
    finally:
        conn.close()


def main():
    global PORT
    from http.server import ThreadingHTTPServer
    S.bootstrap()
    srv = ThreadingHTTPServer(("127.0.0.1", 0), S.Handler)
    PORT = srv.server_address[1]
    threading.Thread(target=srv.serve_forever, daemon=True).start()

    seen = []
    real = S.hmac.compare_digest

    def spy(a, b):
        seen.append((a, b))
        return real(a, b)

    S.hmac.compare_digest = spy
    try:
        right = "Bearer " + TOKEN
        wrong = right[:-1] + ("0" if right[-1] != "0" else "1")
        st, body = ingest(right)
        check("the provider's token is let in (%s)" % st, st == 200, body[:160])
        seen.clear()
        st, body = ingest(wrong)
        check("a token wrong in its last character is 401 (%s)" % st, st == 401, body[:160])
        hit = [p for p in seen for x in p
               if (x.decode("utf-8", "replace") if isinstance(x, bytes) else str(x)) == wrong]
        check("...and it was compared by hmac.compare_digest, which takes as long wherever they differ",
              bool(hit), "compare_digest saw %d calls, none with the token sent" % len(seen))
        st, body = ingest(right[:-1])
        check("a token one character short is 401 (%s)" % st, st == 401, body[:160])
        st, body = ingest(None)
        check("no token is 401 (%s)" % st, st == 401, body[:160])
        st, body = ingest(right.encode() + b"\xe9")
        check("a token with a character outside ASCII is 401, not a crash (%s)" % st, st == 401, body[:160])
        st, body = ingest(b"Bearer \xe9" + TOKEN.encode()[1:])
        check("one the same length as the token is 401 too (%s)" % st, st == 401, body[:160])
    finally:
        S.hmac.compare_digest = real
        srv.shutdown()

    print("\nRESULT: " + ("ALL PASS" if not FAILS else "%d FAILED -> %s" % (len(FAILS), FAILS)))
    return 1 if FAILS else 0


if __name__ == "__main__":
    sys.exit(main())
