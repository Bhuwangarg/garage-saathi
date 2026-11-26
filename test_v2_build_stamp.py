"""Round 2b (26 Nov 2026): the server names the build in everything it serves of the new app.

v2's worker keeps every file of ONE build in a cache named for that build, and a browser replaces a worker only
when the worker's own bytes change. So:

1. The build is written into v2/sw.js as it is served (as it already was into v2/index.html, audit C1), and the
   two say the same build. The worker is still served no-cache, with Service-Worker-Allowed: / (the cutover).
2. Every file of v2 says which build it is (X-GS-Build), so a worker can refuse a file of another build: a deploy
   landing half-way through a worker's download fails that install instead of mixing two builds.
3. With no commit to name it (a local server, a test, a deploy made from a folder), the build is named by what
   is in v2/ -- and changes when any file there changes. A constant "dev" would pin a device to the first build
   it ever saw: its worker's bytes would never change again.
4. GUARD: the old app's files are served exactly as on disk, with no build header: the hold.

    /usr/bin/python3 test_v2_build_stamp.py
    V2BS_ROOT=<export of 1234fde> /usr/bin/python3 test_v2_build_stamp.py     (red: round 2 has none of 1-3)
"""
import os
import re
import shutil
import sys
import tempfile
import threading
import urllib.request

os.environ["DB_PATH"] = tempfile.mktemp(suffix=".db")
os.environ["ENABLE_DEMO_SEED"] = "1"
for _k in ("DATABASE_URL", "TURSO_URL", "TURSO_DATABASE_URL", "TURSO_AUTH_TOKEN", "VERCEL", "VERCEL_GIT_COMMIT_SHA"):
    os.environ.pop(_k, None)
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.environ.get("V2BS_ROOT") or HERE)
sys.path.insert(0, ROOT)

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
    with urllib.request.urlopen("http://127.0.0.1:%d%s" % (PORT, path), timeout=20) as r:
        return r.status, {k.lower(): v for k, v in r.headers.items()}, r.read()


def disk(rel):
    with open(os.path.join(ROOT, rel), "rb") as f:
        return f.read()


try:
    # ---- 1 and 2, with a commit, as on Vercel ----
    os.environ["VERCEL_GIT_COMMIT_SHA"] = "abc1234def5678900000000000000000000000000"
    st, h, sw = get("/v2/sw.js")
    check("the worker is served with its build written in", st == 200 and b"const BUILD = 'abc1234';" in sw and b"__GS_BUILD__" not in sw,
          sw[:0] + re.findall(rb"const BUILD = [^;]*;", sw)[:1].__repr__().encode())
    check("...and still never cached, and still allowed the root scope",
          h.get("cache-control") == "no-cache" and h.get("service-worker-allowed") == "/", h)
    st, h2, page = get("/")
    check("the page at / says the same build", st == 200 and b'data-build="abc1234"' in page)
    check("every file of v2 says its build: the worker", h.get("x-gs-build") == "abc1234", h.get("x-gs-build"))
    check("...the page", h2.get("x-gs-build") == "abc1234", h2.get("x-gs-build"))
    bad = []
    for rel in ("v2/db.js", "v2/sync.js", "v2/boot.js", "v2/ui/tokens.css", "v2/screens/me.js", "v2/index.html"):
        st, h3, body = get("/" + rel)
        if st != 200 or h3.get("x-gs-build") != "abc1234":
            bad.append("%s: %s %s" % (rel, st, h3.get("x-gs-build")))
        if rel != "v2/index.html" and body != disk(rel):
            bad.append(rel + ": not the bytes on disk")
    check("...and every other file of v2, its bytes untouched", not bad, bad)

    # ---- 4, the hold ----
    bad = []
    for rel in ("index.html", "app.js", "sw.js", "db.js", "styles.css"):
        st, h4, body = get("/" + rel)
        if st != 200 or body != disk(rel) or "x-gs-build" in h4:
            bad.append("%s: %s, same bytes %s, header %s" % (rel, st, body == disk(rel), h4.get("x-gs-build")))
    check("GUARD the old app's files are served as on disk, with no build header", not bad, bad)

    # ---- 3, with no commit ----
    os.environ.pop("VERCEL_GIT_COMMIT_SHA", None)
    st, h5, sw2 = get("/v2/sw.js")
    st, h6, page2 = get("/")
    m = re.search(rb"const BUILD = '([^']*)';", sw2)
    b_sw = m.group(1).decode() if m else None
    m2 = re.search(rb'data-build="([^"]*)"', page2)
    b_page = m2.group(1).decode() if m2 else None
    check("with no commit, the worker and the page name the same build, and every file says it",
          b_sw and b_sw == b_page == h5.get("x-gs-build") == h6.get("x-gs-build"), (b_sw, b_page, h5.get("x-gs-build")))
    check("...a build named by what is in v2/, not a constant", bool(b_sw and re.match(r"^dev-[0-9a-f]{10}$", b_sw)), b_sw)

    # A copy of v2/ alone, served as the app root, changed and changed back.
    tmp = tempfile.mkdtemp(prefix="gs-stamp-")
    try:
        shutil.copytree(os.path.join(ROOT, "v2"), os.path.join(tmp, "v2"))
        real_root = S.APP_ROOT
        S.APP_ROOT = tmp
        try:
            first = S._build_id()
            p = os.path.join(tmp, "v2", "screens", "me.js")
            with open(p, "ab") as f:
                f.write(b"\n// a change\n")
            changed = S._build_id()
            with open(p, "rb") as f:
                data = f.read()
            with open(p, "wb") as f:
                f.write(data[:-len(b"\n// a change\n")])
            back = S._build_id()
        finally:
            S.APP_ROOT = real_root
        check("...that changes when a file of v2 changes", first != changed, (first, changed))
        check("...and comes back when the file does", first == back, (first, back))
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
finally:
    srv.shutdown()
    try:
        os.remove(os.environ["DB_PATH"])
    except OSError:
        pass

print("\n%s" % ("all ok" if not FAILS else "%d FAILED" % len(FAILS)))
sys.exit(1 if FAILS else 0)
