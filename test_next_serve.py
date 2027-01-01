"""Saathi Next is served at /next/, and at "/" only when NEXT_AT_ROOT=1 is set.

The server change of slice N2 is three lines and each can be undone by accident, so each is held here:

1. /next and /next/ answer with next/index.html, and the files under /next/ (the kit, the screens, the fonts, the
   manifest) are served as plain files. The page alone has something written into it: which build it is, by which a page
   that is left open for days sees that a newer one is out (next/session.js).
2. "/" is v2's page by default. With NEXT_AT_ROOT unset, or set to anything but 1, a request for "/" is not Saathi
   Next's: the live office app does not change because this feature exists.
3. With NEXT_AT_ROOT=1, "/" is next/index.html -- and /v2/ is still v2's page, the way back.
4. The files that say which build the server is (v2's) also say whose "/" is, X-GS-Root: next, on the day it is Saathi
   Next's and on no other: next/sw.js opens "/" from what it keeps on that word, so said wrongly it would put Saathi
   Next in place of v2.
5. next/sw.js is served no-cache. It has no Service-Worker-Allowed header by default (the browser caps it at
   /next/); with NEXT_AT_ROOT=1 it has it, for that one file and no other.

    /usr/bin/python3 test_next_serve.py
"""
import os
import sys
import tempfile
import threading
import urllib.request

os.environ["DB_PATH"] = tempfile.mktemp(suffix=".db")
os.environ["ENABLE_DEMO_SEED"] = "1"
for _k in ("DATABASE_URL", "TURSO_URL", "TURSO_DATABASE_URL", "TURSO_AUTH_TOKEN", "VERCEL", "VERCEL_GIT_COMMIT_SHA",
           "NEXT_AT_ROOT"):
    os.environ.pop(_k, None)
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import sync_server as S  # noqa: E402
from http.server import ThreadingHTTPServer  # noqa: E402

FAILS = []


def check(label, cond, detail=""):
    print("  %s  %s%s" % ("ok " if cond else "FAIL", label, "" if cond else "\n        " + str(detail)[:300]))
    if not cond:
        FAILS.append(label)


srv = ThreadingHTTPServer(("127.0.0.1", 0), S.Handler)
PORT = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()


def get(path):
    try:
        with urllib.request.urlopen("http://127.0.0.1:%d%s" % (PORT, path), timeout=20) as r:
            return r.status, {k.lower(): v for k, v in r.headers.items()}, r.read()
    except urllib.error.HTTPError as e:
        return e.code, {k.lower(): v for k, v in e.headers.items()}, e.read()


def disk(rel):
    with open(os.path.join(HERE, rel), "rb") as f:
        return f.read()


try:
    NEXT = disk("next/index.html")
    V2 = disk("v2/index.html")

    # both pages carry the server's build; compare on the marker that tells the two apart
    def next_page():
        return NEXT.replace(b"__GS_BUILD__", S._build_id().encode())

    def is_next(body):
        return b'<base href="/next/">' in body

    def is_v2(body):
        return b'<base href="/v2/">' in body

    check("next/index.html says it is the /next/ document", is_next(NEXT))
    check("...and has one place for the build, on its <html>", NEXT.count(b"__GS_BUILD__") == 1
          and b'<html lang="en" data-build="__GS_BUILD__">' in NEXT, NEXT.count(b"__GS_BUILD__"))

    st, h, b = get("/next/")
    check("/next/ serves next/index.html, its build written in", st == 200 and b == next_page(), (st, b[:80]))
    st, h, b = get("/next")
    check("/next serves next/index.html", st == 200 and b == next_page(), (st, b[:80]))
    # /next/index.html is what the worker keeps (next/sw.js INDEX), and the commit is what it asks the server for
    os.environ["VERCEL_GIT_COMMIT_SHA"] = "abc1234def5678"
    st, h, b = get("/next/index.html")
    check("the page the worker keeps says the commit it was deployed from",
          st == 200 and b'<html lang="en" data-build="abc1234">' in b, b[b.find(b"<html"):][:80])
    check("...the same that the worker is told", get("/v2/seats.js?build")[1].get("x-gs-build") == "abc1234")
    os.environ.pop("VERCEL_GIT_COMMIT_SHA")
    st, h, b = get("/next/kit.js")
    check("/next/kit.js is served as the file on disk", st == 200 and b == disk("next/kit.js"), st)
    st, h, b = get("/next/manifest.webmanifest")
    check("/next/manifest.webmanifest is served", st == 200 and b == disk("next/manifest.webmanifest"), st)
    st, h, b = get("/next/fonts/inter-400.woff2")
    check("a font under /next/fonts/ is served", st == 200 and b == disk("next/fonts/inter-400.woff2"), st)

    # ---- default: "/" is v2 ----
    st, h, b = get("/")
    check("by default / is v2's page", st == 200 and is_v2(b) and not is_next(b), (st, b[:80]))
    st, h, sw = get("/next/sw.js")
    check("next/sw.js is served no-cache", st == 200 and h.get("cache-control") == "no-cache", h)
    check("...and by default has no Service-Worker-Allowed (the browser caps it at /next/)",
          "service-worker-allowed" not in h, h)

    os.environ["NEXT_AT_ROOT"] = "0"
    st, h, b = get("/")
    check("NEXT_AT_ROOT=0 leaves / as v2", is_v2(b) and not is_next(b))
    os.environ["NEXT_AT_ROOT"] = "true"
    st, h, b = get("/")
    check("only the value 1 turns it on: 'true' leaves / as v2", is_v2(b) and not is_next(b))

    os.environ.pop("NEXT_AT_ROOT")
    st, h, b = get("/v2/seats.js?build")
    check("...and the file that says the build does not say / is next's", h.get("x-gs-build") and "x-gs-root" not in h, h)
    os.environ["NEXT_AT_ROOT"] = "0"
    st, h, b = get("/v2/seats.js?build")
    check("...nor with NEXT_AT_ROOT=0", h.get("x-gs-build") and "x-gs-root" not in h, h)

    # ---- switched on: "/" is next, v2 is still at /v2/ ----
    os.environ["NEXT_AT_ROOT"] = "1"
    st, h, b = get("/")
    check("NEXT_AT_ROOT=1: / is next/index.html", st == 200 and b == next_page(), (st, b[:80]))
    st, h, b = get("/v2/")
    check("...and /v2/ is still v2's page", st == 200 and is_v2(b))
    st, h, b = get("/next/")
    check("...and /next/ still answers", st == 200 and b == next_page())
    st, h, sw = get("/next/sw.js")
    check("...next/sw.js may now control /", h.get("service-worker-allowed") == "/" and h.get("cache-control") == "no-cache", h)
    st, h, b = get("/next/kit.js")
    check("...and no other file of next gets that header", "service-worker-allowed" not in h, h)
    st, h, b = get("/v2/seats.js?build")
    check("...and the file that says the build says whose / is", h.get("x-gs-build") and h.get("x-gs-root") == "next", h)
    st, h, b = get("/v2/sw.js")
    check("...v2's own worker keeps its header", h.get("service-worker-allowed") == "/", h)
    # A phone that ran v2 at "/" still has v2's worker answering "/" from its cache. Under NEXT_AT_ROOT=1 the
    # server swaps v2/sw.js for a worker that empties v2's caches and unregisters, so "/" reaches next.
    check("...and v2/sw.js is now the retiring worker", st == 200 and b == S._RETIRE_V2_SW
          and b"unregister()" in b and b"garage-saathi-v2-" in b, b[:80])

    os.environ["NEXT_AT_ROOT"] = "0"
    st, h, b = get("/v2/sw.js")
    check("with NEXT_AT_ROOT off, v2/sw.js is v2's real worker", st == 200 and b != S._RETIRE_V2_SW
          and b"retires v2's worker" not in b and b"fetch" in b, b[:80])
finally:
    srv.shutdown()

if FAILS:
    print("\n%d FAILED: %s" % (len(FAILS), "; ".join(FAILS)))
    sys.exit(1)
print("all ok")
