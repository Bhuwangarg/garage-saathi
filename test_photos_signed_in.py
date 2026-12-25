#!/usr/bin/env python3
"""Pictures and papers open only for somebody signed in (docs/v2/plan/saathi-next-photos-signed-in-ui.md, section 6).

Over HTTP on the real server, with a photo store of its own that speaks as much of S3 as the server asks: it checks the
signature of every read by itself, from the bytes that came, and can refuse, hang and hang up.

  A  GET /photos/<name>: who gets the picture, who does not, and what each answer says
  B  the pass: given by signing in and by the first pull, left alone while it is fresh, taken away, worth nothing elsewhere
  C  no picture costs a database connection
  D  the store: the published signature, a refusal, silence, half an answer; and by the public address while that is open
  E  the server's own readers (a claim's mail, the readings by the AI) with the public address closed

    /usr/bin/python3 test_photos_signed_in.py

No PIN is printed: each login gets a random one in this process, on a temp database.
"""
import base64
import contextlib
import hashlib
import hmac
import io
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
for _k in ("DATABASE_URL", "TURSO_URL", "TURSO_DATABASE_URL", "TURSO_AUTH_TOKEN", "VERCEL", "VERCEL_GIT_COMMIT_SHA", "ANTHROPIC_API_KEY",
           "ALLOWED_ORIGIN", "SESSION_TTL_SEC", "R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET", "R2_PUBLIC_URL"):
    os.environ.pop(_k, None)
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
os.chdir(HERE)

import sync_server as S  # noqa: E402
import claim_mail  # noqa: E402
import gate_ai  # noqa: E402
import photo_store as P  # noqa: E402
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer  # noqa: E402

FAILS = []


def check(label, cond, detail=""):
    print("  %s  %s%s" % ("ok " if cond else "FAIL", label, "" if cond else "\n        " + str(detail)[:500]))
    if not cond:
        FAILS.append(label)


S.db().close()
S.bootstrap()
S.UPLOADS = tempfile.mkdtemp()
OWNER = S.create_user("Test Owner", "owner", secrets.token_hex(4))["id"]
PIN = secrets.token_hex(4)
MAN = S.create_user("Test Driver", "driver", PIN)["id"]
srv = ThreadingHTTPServer(("127.0.0.1", 0), S.Handler)
PORT = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()

JPEG, PNG, PDF = b"\xff\xd8\xff\xe0" + b"face" * 40, b"\x89PNG\r\n\x1a\n" + b"card" * 40, b"%PDF-1.7\n" + b"paper" * 40


def ask(path, token=None, cookie=None, body=None, accept=None, https=False, method=None):
    req = urllib.request.Request("http://127.0.0.1:%d%s" % (PORT, path), data=None if body is None else json.dumps(body).encode(), method=method)
    for k, v in (("Authorization", token and "Bearer " + token), ("Cookie", cookie), ("Accept", accept), ("X-Forwarded-Proto", https and "https")):
        if v:
            req.add_header(k, v)
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status, {k.lower(): v for k, v in r.headers.items()}, r.read()
    except urllib.error.HTTPError as e:
        return e.code, {k.lower(): v for k, v in e.headers.items()}, e.read()


def given(headers):
    """The pass in an answer's Set-Cookie, or None when it gave none."""
    line = headers.get("set-cookie")
    return line.split(";")[0].split("=", 1)[1] if line else None


def pic(value):
    return P.COOKIE + "=" + value


def quietly(f, *a, **k):
    out = io.StringIO()
    with contextlib.redirect_stdout(out):
        got = f(*a, **k)
    return got, out.getvalue()


# ---------------------------------------------------------------- the stand-in photo store
ACCESS, SECRET, BUCKET = "test-access", secrets.token_hex(16), "test bucket"
STORED, READS, MODE = {}, [], {"now": "open", "public": False}


def signed_well(h, path):
    """Whether this read is signed for what really came: worked out here, not by photo_store."""
    auth = h.headers.get("Authorization") or ""
    if not auth.startswith("AWS4-HMAC-SHA256 "):
        return False
    said = dict(p.split("=", 1) for p in auth[17:].split(","))
    who, scope = said["Credential"].split("/", 1)
    lines = "".join("%s:%s\n" % (n, h.headers.get(n)) for n in said["SignedHeaders"].split(";"))
    canon = "GET\n%s\n\n%s\n%s\n%s" % (path, lines, said["SignedHeaders"], h.headers.get("x-amz-content-sha256"))
    k = ("AWS4" + SECRET).encode()
    for part in scope.split("/"):
        k = hmac.new(k, part.encode(), hashlib.sha256).digest()
    text = "AWS4-HMAC-SHA256\n%s\n%s\n%s" % (h.headers.get("x-amz-date"), scope, hashlib.sha256(canon.encode()).hexdigest())
    late = abs(time.time() - time.mktime(time.strptime(h.headers.get("x-amz-date"), "%Y%m%dT%H%M%SZ")) + time.timezone)
    return who == ACCESS and "host" in said["SignedHeaders"] and late < 900 and \
        hmac.compare_digest(hmac.new(k, text.encode(), hashlib.sha256).hexdigest(), said["Signature"])


class Store(BaseHTTPRequestHandler):
    def do_GET(self):
        public = self.path.startswith("/public/")
        name = self.path.rsplit("/", 1)[1]
        READS.append(("public " if public else "") + name)
        if public:
            code = 200 if MODE["public"] and name in STORED else 401
        elif MODE["now"] == "silent":
            time.sleep(2)
            return
        elif MODE["now"] == "refuses" or not signed_well(self, self.path) or not self.path.startswith("/test%20bucket/"):
            code = 403
        else:
            code = 200 if name in STORED else 404
        body = STORED[name] if code == 200 else b"<Error/>"
        self.send_response(code)
        self.send_header("Content-Type", "application/octet-stream")
        self.send_header("Content-Length", str(len(body) + (50 if MODE["now"] == "half" and not public else 0)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *a):
        pass


store = ThreadingHTTPServer(("127.0.0.1", 0), Store)
threading.Thread(target=store.serve_forever, daemon=True).start()
BASE = "http://127.0.0.1:%d" % store.server_address[1]


def store_is(mode):
    """The stand-in's behaviour from here on. It is another day: nobody is still waiting out an earlier silence."""
    MODE["now"] = mode
    P._quiet.clear()


def use_store(on=True):
    S._USE_R2 = on
    S.R2_ACCOUNT_ID, S.R2_BUCKET, S.R2_ACCESS_KEY, S.R2_SECRET_KEY, S.R2_PUBLIC_URL = \
        ("a" * 32, BUCKET, ACCESS, SECRET, BASE + "/public") if on else ("", "", "", "", "")
    P.STORE = BASE
    P.TIMEOUT = 0.7


def put(raw, ext):
    name = secrets.token_hex(16) + "." + ext
    STORED[name] = raw
    return name


use_store()
FACE, CARD, PAPER = put(JPEG, "jpg"), put(PNG, "png"), put(PDF, "pdf")
GONE = "0" * 32 + ".jpg"

# ---------------------------------------------------------------- A
print("A. Who gets a picture")
code, head, body = ask("/auth/login", body={"userId": MAN, "pin": PIN})
TOKEN, PASS = json.loads(body)["token"], given(head)
code, head, body = ask("/photos/" + FACE, cookie=pic(PASS or ""))
check("signed in: the picture, its bytes and its type", (code, body, head.get("content-type")) == (200, JPEG, "image/jpeg"), (code, head, body[:80]))
check("kept by that browser for thirty days and by no other cache", head.get("cache-control") == "private, max-age=2592000, immutable", head)
check("no page elsewhere can read it, and it is never taken for a page",
      "access-control-allow-origin" not in head and head.get("x-content-type-options") == "nosniff", head)
check("a PNG and a PDF come as what they are", [ask("/photos/" + n, cookie=pic(PASS))[1].get("content-type") for n in (CARD, PAPER)] == ["image/png", "application/pdf"])
check("a session token will do as well", ask("/photos/" + FACE, token=TOKEN)[2] == JPEG)
check("through the live host's rewrite too", ask("/api/index?__p=/photos/" + FACE, cookie=pic(PASS))[2] == JPEG)
READS.clear()
no = ask("/photos/" + FACE)
check("nobody signed in: 401, and the store is not even asked", (no[0], json.loads(no[2]), no[1].get("cache-control")) == (401, {"error": "unauthorized"}, "no-store") and not READS, (no, READS))
check("...the same answer for a picture there is not", ask("/photos/" + GONE)[::2] == no[::2])
page = ask("/photos/" + FACE, accept="text/html,application/xhtml+xml,*/*;q=0.8")
check("a browser that opens the address is asked to sign in, in both languages", page[0] == 401 and page[1]["content-type"].startswith("text/html")
      and "Sign in to see this picture" in page[2].decode() and "साइन इन" in page[2].decode() and page[1].get("cache-control") == "no-store", page)
check("...and that page is the same for a picture there is not", ask("/photos/" + GONE, accept="text/html")[2] == page[2])
gone = ask("/photos/" + GONE, cookie=pic(PASS))
check("signed in, a picture there is not: 404, and that browser need not ask again for ten minutes", (gone[0], gone[1].get("cache-control")) == (404, "private, max-age=600"), gone)
odd = {n: ask("/photos/" + n, cookie=pic(PASS))[0] for n in
       ("x.jpg", FACE + "/x", FACE[:-3] + "html", FACE.upper(), "../sync_server.py", "..%2Fsync_server.py", "", "a/" + FACE, FACE + "%00", "%2e%2e/" + FACE)}
check("no other name is served", set(odd.values()) == {404}, odd)

# ---------------------------------------------------------------- B
print("\nB. The pass")
line = ask("/auth/login", body={"userId": MAN, "pin": PIN})[1]["set-cookie"]
check("signing in gives it: for pictures of the whole site, unreadable to scripts, for a day and a half",
      line.startswith("gs_photos=" + MAN + ".") and set(line.split("; ")[1:]) == {"Path=/", "Max-Age=129600", "HttpOnly", "SameSite=Lax"}, line)
check("over https it is for https alone", ask("/auth/login", body={"userId": MAN, "pin": PIN}, https=True)[1]["set-cookie"].endswith("; Secure"))
check("a wrong PIN gives none", given(ask("/auth/login", body={"userId": MAN, "pin": PIN + "x"})[1]) is None)
first = ask("/pull?since=0", token=TOKEN)
check("a phone signed in already gets one with its first pull", first[0] == 200 and ask("/photos/" + FACE, cookie=pic(given(first[1]) or "x"))[0] == 200, first[1])
check("...and no other while that one is fresh", given(ask("/v2/data/pull?since=0", token=TOKEN, cookie="a=b; " + pic(PASS) + "; c=d")[1]) is None)
KEY, now = S._photo_key(), time.time()
old = P.make_pass(KEY, MAN, now - 13 * 3600)                                # 23 hours left
check("with less than a day left the pull brings a new one, and the old one still opens", given(ask("/pull?since=0", token=TOKEN, cookie=pic(old))[1]) not in (None, old)
      and ask("/photos/" + FACE, cookie=pic(old))[0] == 200)
uid, until, sig = PASS.rsplit(".", 2)
bad = {"run out": P.make_pass(KEY, MAN, now - 37 * 3600), "for somebody else, by hand": OWNER + "." + until + "." + sig, "made longer by hand": "%s.%d.%s" % (uid, int(until) + 9, sig),
       "of another key": P.make_pass(b"k" * 32, MAN), "cut": PASS[:-1], "empty": "", "a session token": TOKEN, "no number": uid + ".9e9." + sig, "a number of 5,000 digits": uid + "." + "9" * 5000 + "." + sig, "odd letters": uid + "." + until + ".é"}
got = {k: ask("/photos/" + FACE, cookie=pic(v.encode().decode("latin-1")))[0] for k, v in bad.items()}
check("one that is changed, run out or not a pass opens nothing", set(got.values()) == {401}, got)
got = {k: given(ask("/pull?since=0", token=TOKEN, cookie=pic(v.encode().decode("latin-1")))[1]) for k, v in bad.items()}
check("...and the next pull puts a good one in its place", all(v and P.pass_uid(KEY, v) == MAN for v in got.values()), got)
other = P.make_pass(KEY, OWNER)
check("somebody else's pass on this phone is changed for their own", P.pass_uid(KEY, given(ask("/pull?since=0", token=TOKEN, cookie=pic(other))[1])) == MAN)
odd_id = "u-é; x.1|2"
check("a login's id of odd letters goes there and back", P.pass_uid(KEY, P.from_cookies("x=1; " + P.cookie(P.make_pass(KEY, odd_id), True).split(";")[0])) == odd_id)
out = ask("/pull?since=0", token=TOKEN + "x", cookie=pic(PASS))
check("a login that is refused loses it", out[0] == 401 and given(out[1]) == "" and "Max-Age=0" in out[1]["set-cookie"], out[1])
check("...and a phone that has none is told nothing of it", given(ask("/pull?since=0", token=TOKEN + "x")[1]) is None)
os.environ["VERCEL_ENV"] = "preview"
theirs = P.make_pass(S._photo_key(), MAN)
del os.environ["VERCEL_ENV"]
check("a pass from a copy of this server that holds the same store's keys opens nothing here", ask("/photos/" + FACE, cookie=pic(theirs))[0] == 401)


def salt_of(who):
    c = S.db()
    got = c.execute("SELECT salt FROM users WHERE id=?", (who,)).fetchone()[0]
    c.close()
    return got


def session(who, left, salt=None):
    """A session of `who` that has `left` seconds to go, as the server signs one."""
    until = int(time.time() + left)
    return "%s.%d.%s" % (who, until, S._token_sig(who, until, salt or salt_of(who)))


leaver = S.create_user("Test Leaver", "driver", secrets.token_hex(4))["id"]
changed = S.create_user("Test Changed", "driver", secrets.token_hex(4))["id"]
LEFT, LEFT_LATE, CHANGED, RAN_OUT = session(leaver, 3600), session(leaver, -3600), session(changed, 3600), session(MAN, -60)
ask("/auth/users/delete", token=session(OWNER, 3600), body={"id": leaver})
S.set_pin(changed, secrets.token_hex(4))
drops = lambda r: r[1].get("clear-site-data") == '"cache"'  # noqa: E731
got = {k: (r[0], drops(r), given(r[1])) for k, r in ((k, ask("/pull?since=0", token=t, cookie=pic(PASS))) for k, t in
       (("the login deleted", LEFT), ("...a day after", LEFT_LATE), ("another PIN", CHANGED)))}
check("a login that was deleted or got another PIN: the pull also tells the browser to drop the pictures it kept", set(got.values()) == {(401, True, "")}, got)
got = {k: (r[0], drops(r)) for k, r in ((k, ask("/pull?since=0", token=t, cookie=pic(PASS))) for k, t in (("ran out", RAN_OUT), ("no session", None), ("not a session", "x.y")))}
check("...one that has only run its time keeps them: the same person signs in again", set(got.values()) == {(401, False)}, got)
r = ask("/photos/out", body={}, token=RAN_OUT, cookie=pic(PASS))
check("the app opened on a session that ran its time: asked, the server lets the pictures be", (r[0], json.loads(r[2]), drops(r), given(r[1])) == (200, {"ok": True, "kept": True}, False, None), r)
got = {k: (r[0], drops(r), given(r[1])) for k, r in ((k, ask("/photos/out", body={}, token=t, cookie=pic(PASS))) for k, t in (("deleted", LEFT_LATE), ("another PIN", CHANGED), ("not a session", "x.y")))}
check("...and takes them when the login is gone", set(got.values()) == {(200, True, "")}, got)
r = ask("/photos/out", body={}, token=TOKEN, cookie=pic(P.make_pass(KEY, OWNER)))
check("a sign-out made good after somebody else signed in: the last one's pictures go, and the pass is the new one's", drops(r) and P.pass_uid(KEY, given(r[1])) == MAN, r[1])
out = ask("/photos/out", body={}, cookie=pic(PASS))
check("signing out takes it away, and what the browser kept", out[0] == 200 and given(out[1]) == "" and "Max-Age=0" in out[1]["set-cookie"] and out[1].get("clear-site-data") == '"cache"', out[1])
doors = [("/pull?since=0", None), ("/v2/data/pull?since=0", None), ("/push", {"records": []}), ("/upload", {"data": "data:,"}), ("/photos/" + FACE + "x", None), ("/gps", None)]
got = {p: ask(p, cookie=pic(PASS), body=b)[0] for p, b in doors}
check("it opens pictures and nothing else", all(v in (401, 404) for v in got.values()) and got["/pull?since=0"] == got["/push"] == got["/upload"] == 401, got)

# ---------------------------------------------------------------- C
print("\nC. No database")
real_db, asked = S.db, []


def no_db(*a, **k):
    asked.append(1)
    raise RuntimeError("the database was asked")


S.db = no_db
try:
    got = [ask("/photos/" + FACE, cookie=pic(PASS))[0], ask("/photos/" + FACE)[0], ask("/photos/" + GONE, cookie=pic(PASS))[0], ask("/photos/out", body={}, cookie=pic(PASS))[0]]
finally:
    S.db = real_db
check("a picture, a refusal and a sign-out ask nothing of it", got == [200, 401, 404, 200] and not asked, (got, asked))

# ---------------------------------------------------------------- D
print("\nD. The photo store")
# The worked example of AWS's own documentation (Signature Version 4, GET Object): its made-up keys, its date, its answer.
head = P.signed_headers("examplebucket.s3.amazonaws.com", "/test.txt", "AKIA" + "IOSFODNN7EXAMPLE", "wJalrXUtnFEMI/K7MDENG" + "/bPxRfiCYEXAMPLEKEY",
                        now=1369353600, region="us-east-1", more={"Range": "bytes=0-9"})
check("the signature is the one the documentation works out", head["authorization"].endswith("Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41"), head)
everything = ""
for mode, what in (("refuses", "refuses this server"), ("silent", "does not answer"), ("half", "hangs up half way")):
    store_is(mode)
    r, said = quietly(ask, "/photos/" + FACE, cookie=pic(PASS))
    everything += said
    check("the store %s: 502, kept nowhere, and the log says so" % what, (r[0], r[1].get("cache-control")) == (502, "no-store") and "photo store:" in said, (r, said))
    MODE["public"] = True
    r, said = quietly(ask, "/photos/" + FACE, cookie=pic(PASS))
    everything += said
    check("...with its public address still open the picture comes that way, and the log says so", r[0] == 200 and r[2] == JPEG and "read by its public address" in said, (r[0], said))
    MODE["public"] = False
check("no secret and no key is in what the log says", "photo store" in everything and SECRET not in everything and ACCESS not in everything, everything)
store_is("open")
READS.clear()
ask("/photos/" + FACE, cookie=pic(PASS))
check("while the store answers, its public address is not asked", READS == [FACE], READS)
store_is("silent")
READS.clear()
t0 = time.monotonic()
quietly(ask, "/photos/" + FACE, cookie=pic(PASS))
waited, t0 = time.monotonic() - t0, time.monotonic()
got = [quietly(ask, "/photos/" + n, cookie=pic(PASS))[0][0] for n in (FACE, CARD, PAPER) * 4]
check("after a silence the next pictures are not waited for: a page of them would hold every line the browser has to this server",
      waited >= 0.6 and set(got) == {502} and time.monotonic() - t0 < 0.6 and READS.count(FACE) == 1, (waited, time.monotonic() - t0, got, READS))
MODE["now"] = "open"
check("...the store back, they come once that quarter of a minute is over", quietly(ask, "/photos/" + FACE, cookie=pic(PASS))[0][0] == 502 and P.QUIET_SEC == 15)
for door in P._quiet:
    P._quiet[door] = time.monotonic()
check("...and all of them at once, after the first", [ask("/photos/" + n, cookie=pic(PASS))[0] for n in (FACE, CARD)] == [200, 200] and not P._quiet, P._quiet)
store_is("silent")
quietly(ask, "/photos/" + FACE, cookie=pic(PASS))
for door in P._quiet:
    P._quiet[door] = time.monotonic()
READS.clear()
group = [threading.Thread(target=ask, args=("/photos/" + FACE,), kwargs={"cookie": pic(PASS)}) for _ in range(8)]
for t in group:
    t.start()
for t in group:
    t.join()
check("...still silent then: one asks for all", READS.count(FACE) == 1, READS)
store_is("open")


class Uploads:
    def head_bucket(self, **k):
        return {}


S._r2_client, was = Uploads, S._r2_client
got = {}
for mode in ("open", "refuses", "silent"):
    store_is(mode)
    S._R2_PROBE["at"] = 0
    got[mode] = quietly(ask, "/health")[0]
    got[mode] = json.loads(got[mode][2])["r2"]["read"] if got[mode][0] == 200 else got[mode]
S._R2_PROBE["at"], S._r2_client = 0, was
check("/health says whether this server can read a picture by itself: what shows that the bucket can be closed", got == {"open": "ok", "refuses": "HTTP 403", "silent": "TimeoutError"}, got)
store_is("open")
lying = secrets.token_hex(16) + ".jpg"
with open(os.path.join(S.UPLOADS, lying), "wb") as f:
    f.write(JPEG + b"disk")
check("an upload that fell back to this server's disk is found there", ask("/photos/" + lying, cookie=pic(PASS))[2] == JPEG + b"disk")

# ---------------------------------------------------------------- E
print("\nE. The server's own readers, with the public address closed")
face_url = S.R2_PUBLIC_URL + "/" + FACE
got = claim_mail.load_attachment(face_url, S.R2_PUBLIC_URL, S.UPLOADS, S._UPLOAD_NAME, http_get=S._claim_photo_get)
check("a claim's mail gets its picture", got == (JPEG, "image/jpeg"), got)
store_is("silent")
try:
    claim_mail.load_attachment(face_url, S.R2_PUBLIC_URL, S.UPLOADS, S._UPLOAD_NAME, http_get=S._claim_photo_get)
    got = "no error"
except claim_mail.FetchFailed as e:
    got = e
check("...and says so when the store does not answer", isinstance(got, claim_mail.FetchFailed), got)
store_is("open")
b = gate_ai.image_block(face_url)
check("the AI is given the picture itself, not an address", b and b["source"] == {"type": "base64", "media_type": "image/jpeg", "data": base64.b64encode(JPEG).decode()}, b)
check("...a paper is not a picture, and a picture that is gone is none", gate_ai.image_block(S.R2_PUBLIC_URL + "/" + PAPER) is None and gate_ai.image_block(S.R2_PUBLIC_URL + "/" + GONE) is None)
check("...the stored address of any of our hosts is ours", gate_ai.image_block("https://old.example/uploads/" + FACE)["source"]["type"] == "base64")
check("...and an address that is not ours goes as it is", gate_ai.image_block("https://elsewhere.example/p.jpg") == {"type": "image", "source": {"type": "url", "url": "https://elsewhere.example/p.jpg"}})

t0 = S.now_ms()


def save(st, i, d):
    c = S.db()
    S._upsert_record(c, st, i, dict(d, id=i), S.now_ms(), S._base_rev(c))
    c.commit()
    c.close()


save("gatechecks", "gc-1", {"status": "released", "startedAt": t0 - 60000, "busId": "b1", "items": {k: {"photo": face_url, "ok": True} for k in gate_ai.PHOTO_ITEMS}})
save("driverreports", "dr-1", {"busId": "b1", "problem": "Brake noise", "status": "open", "photo": face_url, "createdAt": t0 - 60000, "at": t0 - 60000, "by": MAN})
sent = []


def claude(method, path, body=None, **k):
    sent.append(json.dumps(body))
    return {"content": []}


store_is("silent")
for name, tick in (("a gate check", S.gate_ai_tick), ("a driver's report", S.report_ai_tick)):
    try:
        got = quietly(tick, call=claude)[0]
    except Exception as e:
        got = (0, repr(e))
    check("the store silent: the reading of %s goes on without a crash" % name, got[0] == 200, got)
check("...the gate check is not read without its pictures, and waits", not any("Brake noise" not in s for s in sent) and not S._store_rows(S.db(), "gateai"), sent[:1])
store_is("open")
sent.clear()
got = quietly(S.gate_ai_tick, call=claude)[0]
check("...and is read once the store answers, its pictures with it", len(sent) == 1 and base64.b64encode(JPEG).decode() in sent[0] and "public" not in sent[0], (got, sent[:1]))
store_is("silent")
got = quietly(S.read_bill, {"id": OWNER, "role": "owner"}, face_url, call=claude)[0]
check("a bill's photo that cannot be had: says so, and no reading of the day is used up", got[0] == 502 and not S.db().execute("SELECT 1 FROM aiusage WHERE k LIKE 'bill:%'").fetchone(), got)
store_is("open")

print("\nF. With no store at all: the disk")
use_store(False)
code, head, body = ask("/auth/login", body={"userId": MAN, "pin": PIN})
mine = given(head)
up = json.loads(ask("/upload", token=TOKEN, body={"data": "data:image/jpeg;base64," + base64.b64encode(JPEG).decode()})[2])
path = "/" + up["url"].split("/", 3)[3]
check("an upload is opened with the pass, under either address", ask(path, cookie=pic(mine))[2] == JPEG and ask("/photos/" + path.rsplit("/", 1)[1], cookie=pic(mine))[2] == JPEG, up)
check("...and by nobody without it", ask(path)[0] == 401 and ask("/photos/" + path.rsplit("/", 1)[1])[0] == 401)

print("\n%s" % ("all ok" if not FAILS else "%d FAILED: %s" % (len(FAILS), FAILS)))
sys.exit(1 if FAILS else 0)
