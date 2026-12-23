"""Pictures and papers: read by this server alone, shown only to somebody signed in.

docs/v2/plan/saathi-next-photos-signed-in-ui.md. Until 22 Dec 2026 a picture lay at a public address, and whoever had the
address had the licence or the Aadhaar card behind it, for ever (LIVE-ISSUES 7). Now the app asks this server for it.

Three things are here, and none of them touches the database: a page of faces asks for twenty pictures at once, and each
may land on a container that has only just started.
  the pass       what an <img> brings to show that somebody is signed in: a cookie, for it can carry no header
  the signature  of a read from the photo store (Cloudflare R2, which speaks S3's protocol). By hand: boto3, which does
                 the uploads, takes longer to load than the picture takes to come
  the read
"""
import hashlib
import hmac
import http.client
import ssl
import time
import urllib.error
import urllib.parse
import urllib.request

COOKIE = "gs_photos"
PASS_SEC = 36 * 3600                    # how long a pass is good: over a night and the morning after it
RENEW_BELOW_SEC = 24 * 3600             # with less than this left, the next pull brings a new one
STORE = "https://%s.r2.cloudflarestorage.com"
TIMEOUT = 10                            # seconds the store has to answer in
QUIET_SEC = 15                          # after a silence of that length, how long nobody else waits for it (_open)
_EMPTY = hashlib.sha256(b"").hexdigest()


class NotThere(Exception):
    """The store has no such picture."""


class NoAnswer(Exception):
    """The store did not answer, or refused this server."""


# ---------------------------------------------------------------- the pass

def _sig(key, uid, until):
    return hmac.new(key, ("picture|%s|%s" % (uid, until)).encode(), hashlib.sha256).hexdigest()


def make_pass(key, uid, now=None):
    until = int((time.time() if now is None else now) + PASS_SEC)
    return "%s.%d.%s" % (urllib.parse.quote(uid, safe=""), until, _sig(key, uid, until))


def _read_pass(key, value, now):
    """(login id, seconds left) of a good pass, else (None, 0)."""
    parts = (value or "").rsplit(".", 2)
    if len(parts) != 3 or not (parts[1].isascii() and parts[1].isdigit() and len(parts[1]) < 16):
        return None, 0
    uid, left = urllib.parse.unquote(parts[0]), int(parts[1]) - (time.time() if now is None else now)
    if left <= 0 or not hmac.compare_digest(_sig(key, uid, parts[1]).encode(), parts[2].encode("utf-8", "surrogatepass")):
        return None, 0
    return uid, left


def pass_uid(key, value, now=None):
    """Whose pass this is, or None when it is not one, or has run out."""
    return _read_pass(key, value, now)[0]


def pass_fresh(key, value, uid, now=None):
    """Whether this pass needs no new one: it is `uid`'s own, and good for a day yet."""
    who, left = _read_pass(key, value, now)
    return who == uid and left >= RENEW_BELOW_SEC


def from_cookies(header):
    """The pass in a Cookie header, or "". By hand: http.cookies gives up on the whole header at one odd cookie."""
    for part in (header or "").split(";"):
        name, _, value = part.strip().partition("=")
        if name == COOKIE:
            return value.strip().strip('"')
    return ""


def cookie(value, secure, seconds=PASS_SEC):
    """The Set-Cookie line that gives a pass; with "" and 0, the one that takes it away. HttpOnly: no script needs it."""
    return "%s=%s; Path=/; Max-Age=%d; HttpOnly; SameSite=Lax%s" % (COOKIE, value, seconds, "; Secure" if secure else "")


# ---------------------------------------------------------------- the read

def signed_headers(host, path, access, secret, now=None, region="auto", more=None):
    """The headers of a signed GET (AWS Signature Version 4). `more`: further headers to send, signed too."""
    stamp = time.strftime("%Y%m%dT%H%M%SZ", time.gmtime(time.time() if now is None else now))
    head = dict({k.lower(): v for k, v in (more or {}).items()}, **{"host": host, "x-amz-content-sha256": _EMPTY, "x-amz-date": stamp})
    names = ";".join(sorted(head))
    asked = "\n".join(["GET", path, ""] + ["%s:%s" % (k, head[k]) for k in sorted(head)] + ["", names, _EMPTY])
    scope = "%s/%s/s3/aws4_request" % (stamp[:8], region)
    key = ("AWS4" + secret).encode()
    for part in (stamp[:8], region, "s3", "aws4_request"):
        key = hmac.new(key, part.encode(), hashlib.sha256).digest()
    to_sign = "\n".join(["AWS4-HMAC-SHA256", stamp, scope, hashlib.sha256(asked.encode()).hexdigest()])
    head["authorization"] = "AWS4-HMAC-SHA256 Credential=%s/%s,SignedHeaders=%s,Signature=%s" % (
        access, scope, names, hmac.new(key, to_sign.encode(), hashlib.sha256).hexdigest())
    return head


_TLS = None


def _tls():
    """Checked against certifi's list where it is installed: the runtime's own is not where Python looks (_r2_client)."""
    global _TLS
    if _TLS is None:
        try:
            import certifi
            _TLS = ssl.create_default_context(cafile=certifi.where())
        except Exception:
            _TLS = ssl.create_default_context()
    return _TLS


_quiet = {}             # an address of the store -> until when (time.monotonic) nobody waits for it


def _open(base, req):
    """The bytes behind `req`, at the store's address `base`.

    An address that kept somebody waiting the whole TIMEOUT for nothing is not waited for again in the next QUIET_SEC. A
    browser has six lines to this server where it speaks HTTP/1.1 (behind a virus scanner or a proxy that opens https), and
    a page of faces took all six for as long as the store was silent: the records waited behind them, one pull in 34 s
    where there had been nine. After that quiet one request asks, for all."""
    now = time.monotonic()
    if _quiet.get(base, 0) > now:
        raise TimeoutError
    if base in _quiet:
        _quiet[base] = now + TIMEOUT
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT, context=_tls() if base.startswith("https:") else None) as r:
            raw = r.read()
    except Exception as e:
        if isinstance(getattr(e, "reason", None) or e, TimeoutError):
            _quiet[base] = time.monotonic() + QUIET_SEC
        else:
            _quiet.pop(base, None)
        raise
    _quiet.pop(base, None)
    return raw


def read(account, bucket, access, secret, name):
    """The bytes of one picture. `name` is one this server gave (sync_server._UPLOAD_NAME): it goes in the address as it is."""
    base = STORE % account if "%s" in STORE else STORE
    path = "/%s/%s" % (urllib.parse.quote(bucket, safe=""), name)
    req = urllib.request.Request(base + path, headers=signed_headers(
        urllib.parse.urlsplit(base).netloc, path, access, secret))
    try:
        return _open(base, req)
    except urllib.error.HTTPError as e:
        e.close()
        if e.code == 404:
            raise NotThere(name) from None
        raise NoAnswer("HTTP %d" % e.code) from None
    except (OSError, http.client.HTTPException) as e:       # URLError, a timeout and a cut-off answer among them
        raise NoAnswer(type(getattr(e, "reason", None) or e).__name__) from None


def read_public(base, name):
    """The same picture by the store's public address, while it is open; None when that does not give it either."""
    if not base:
        return None
    try:
        return _open(base, urllib.request.Request(base + "/" + name, headers={"User-Agent": "garage-saathi"}))
    except (OSError, http.client.HTTPException):            # HTTPError is an OSError
        return None
