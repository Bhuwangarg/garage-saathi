#!/usr/bin/env python3
"""Garage Saathi — dev sync + auth + file server.

A tiny shared "cloud" so multiple devices reconcile their data, now with:
  - Accounts:  server-side users with salted+hashed PINs and login tokens.
  - Auth:      /push, /pull and /upload require a valid Bearer token (401 otherwise).
  - Photos:    /upload stores image bytes as files; only the URL syncs in records.

Conflict rule stays last-write-wins by the client's `updatedAt`. This exists to
DEMONSTRATE the production architecture locally; swap for Supabase / hosted Node
(same endpoints) for real deployment.

Run:  python3 sync_server.py        (listens on 0.0.0.0:8766)
"""
import base64
import collections
import hashlib
import hmac
import secrets as _secrets
import json
import math
import os
import re
import sqlite3
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
import weakref

import crew_trace
import advisor_ai
import bill_ai
import digest_ai
import coach_ai
import core_ai
import gate_ai
import name_ai
import photo_store
import report_ai
import review_ai
import v2_perms
import v2_outside
import wa_client
import claim_mail
import bustime_store   # bus timing: docs/superpowers/specs/2026-12-21-bus-timing-design.md
import bustime_jobs
import bus_track       # our buses' positions to Mahalaxmi OS: docs/v2/plan/bus-track-sender.md
import insurance_jobs
import insurance_rules
import hazri_rules      # the crew hazri: docs/v2/plan/crew-hazri-contract.md
import hazri_close
import hazri_month
import old_claims   # old-claims-in-app-contract.md: the old tracker's claims, brought in by the owner
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs, urlencode

DB = os.environ.get("DB_PATH", "sync.db")
UPLOADS = os.environ.get("UPLOADS_DIR", "uploads")
# Free persistence: point at a Turso (libSQL) database when these are set.
# Same SQL — Turso *is* SQLite — so nothing else in the server changes.
# Accept either our name or Turso's conventional TURSO_DATABASE_URL.
TURSO_URL = os.environ.get("TURSO_URL", "") or os.environ.get("TURSO_DATABASE_URL", "")
TURSO_TOKEN = os.environ.get("TURSO_AUTH_TOKEN", "")
# Postgres (Supabase). Takes precedence over everything else when set: it is the
# only option here that is durable without a paid disk.
DATABASE_URL = (os.environ.get("DATABASE_URL") or "").strip()
_USE_PG = bool(DATABASE_URL)
_USE_TURSO = bool(TURSO_URL and TURSO_TOKEN) and not _USE_PG
# Is the SQLite file on a mounted disk that survives a redeploy? Nothing mounts one
# on the current (serverless) host, so this stays false there unless a deployment
# explicitly mounts /data or sets DB_DISK_PERSISTENT=1. Without this the
# disk-backed path reports itself as ephemeral and looks like data loss waiting
# to happen, which is how Turso got added in the first place.
_DISK_PERSISTENT = (os.environ.get("DB_DISK_PERSISTENT", "") == "1"
                    or os.path.dirname(os.path.abspath(DB)) == "/data")
# Serving an EMPTY database is worse than serving nothing: staff log in, do a
# day's work, and it lands somewhere that is not the source of truth. So when
# Turso is configured and unreachable we refuse to start rather than fall back.
# Set ALLOW_SQLITE_FALLBACK=1 only as a deliberate emergency override.
_ALLOW_FALLBACK = os.environ.get("ALLOW_SQLITE_FALLBACK", "") == "1"


class DatabaseUnavailable(RuntimeError):
    pass


class DatabaseBusy(DatabaseUnavailable):
    """Every Postgres connection this process may have is out, and none came back in _PgConn.WAIT_SEC.
    Answered 503 by _one_request: the phone keeps what it was sending and asks again."""


# Persistence has to be OBSERVED, not inferred. Reporting `persistent: true`
# because DB_PATH starts with /data says nothing about whether a disk is mounted
# there — an unmounted /data is ordinary container storage that resets on every
# restart, and the server cannot tell the difference from the path alone.
#
# So each boot appends a line to a marker file next to the database. If lines
# from an EARLIER boot are still there, the storage demonstrably survived a
# restart. That is proof rather than a guess.
_DISK_BOOTS = 0
_DISK_ERROR = None


def _record_boot():
    global _DISK_BOOTS, _DISK_ERROR
    path = os.path.join(os.path.dirname(os.path.abspath(DB)) or ".", ".boots")
    try:
        os.makedirs(os.path.dirname(path), exist_ok=True)
        prior = []
        if os.path.exists(path):
            with open(path) as f:
                prior = [ln for ln in f.read().splitlines() if ln.strip()]
        # Keep the file small but keep the earliest line — it is the evidence.
        keep = (prior[:1] + prior[-40:]) if len(prior) > 41 else prior
        with open(path, "w") as f:
            f.write("\n".join(keep + ["%d %s" % (int(time.time()), BUILD_TAG)]) + "\n")
        _DISK_BOOTS = len(prior) + 1
    except Exception as e:
        _DISK_ERROR = str(e)
_SCHEMA_OK = False

# Free, persistent photo storage: Cloudflare R2 (S3-compatible, 10 GB free).
# Activated only when all of these are set; otherwise photos go to local disk
# (fine for dev, ephemeral on a free host). R2_PUBLIC_URL is what every stored
# address starts with. Since 22 Dec 2026 the app asks this server for a picture
# (GET /photos/<name>, photo_store.py), so the bucket need not be open to all; the
# phones on an older version are the only ones that still read that address.
R2_ACCOUNT_ID = os.environ.get("R2_ACCOUNT_ID", "")
R2_ACCESS_KEY = os.environ.get("R2_ACCESS_KEY_ID", "")
R2_SECRET_KEY = os.environ.get("R2_SECRET_ACCESS_KEY", "")
R2_BUCKET = os.environ.get("R2_BUCKET", "")
R2_PUBLIC_URL = os.environ.get("R2_PUBLIC_URL", "").rstrip("/")   # e.g. https://pub-xxxx.r2.dev
_USE_R2 = bool(R2_ACCOUNT_ID and R2_ACCESS_KEY and R2_SECRET_KEY and R2_BUCKET and R2_PUBLIC_URL)
_r2 = None
def _r2_client():
    global _r2
    if _r2 is None:
        import boto3  # lazy — only needed when R2 is configured
        # Verify against certifi's bundle when it is installed. Every upload in
        # production failed with an SSLError while Postgres TLS worked fine,
        # which is what a runtime with no CA bundle where botocore expects one
        # looks like. Falls back to the default when certifi is absent.
        verify = True
        try:
            import certifi
            verify = certifi.where()
        except Exception:
            pass
        _r2 = boto3.client(
            "s3",
            endpoint_url=f"https://{R2_ACCOUNT_ID}.r2.cloudflarestorage.com",
            aws_access_key_id=R2_ACCESS_KEY, aws_secret_access_key=R2_SECRET_KEY,
            region_name="auto", verify=verify,
        )
    return _r2
# eChallan.app — traffic-violation lookup by registration number. Server-side only:
# their own docs say never to expose the key in browser-side widgets, and every
# device running this PWA would otherwise ship it. Set ECHALLAN_API_KEY in the host
# environment; without it the /challans endpoint reports "not configured" rather
# than failing obscurely.
ECHALLAN_API_KEY = os.environ.get("ECHALLAN_API_KEY", "")
ECHALLAN_BASE = os.environ.get("ECHALLAN_BASE", "https://api.echallan.app")

# Bumped by hand whenever a server change needs to be confirmed live. Vercel
# deploys on push, but an env-var change alone does NOT redeploy — it restarts the
# function with the OLD code. /health reporting a stale build (alongside `commit`)
# is the only way to tell that apart from a missing route, without dashboard access.
BUILD_TAG = "2026-08-22-vercel-10"

PORT = int(os.environ.get("PORT", "8766"))      # cloud hosts inject $PORT


class _WriteLock:
    """The process's write lock, `with _lock:`. An exception that leaves the block
    rolls back what this thread had open on Postgres before the next writer gets in.

    On SQLite a write that raised is dropped with its connection. On Postgres it
    stayed open on the thread's connection, holding its row locks, until the end
    of the request, and a later block in the same request that swallowed the error
    and committed something else committed it too (server-bugs report, S3).

    A request queued here holds no Postgres connection, and the one that has the
    lock is given one at once (_PgConn._take), so neither can wait for the other.
    Every poll and every push passes through this lock, and the one inside it may
    be waiting for another container's long write (_base_rev). Each request queued
    behind it used to hold a connection of its own all that time, and one more was
    opened for whoever had waited 5 s for one: 97 of the database's 100 within 12 s
    of a 20 s stall, and then answers of 500 (review of 22 Dec, SRV-2)."""

    def __init__(self):
        self._l = threading.Lock()
        self._who = None                # the thread that has it

    def __enter__(self):
        self.acquire()
        return self

    def __exit__(self, kind, value, tb):
        try:
            if kind is not None and _PG_CONN is not None:
                _PG_CONN.rollback()
        finally:
            self.release()
        return False

    def acquire(self, blocking=True, timeout=-1):
        if _PG_CONN is not None:
            _PG_CONN.put_down()
        if not self._l.acquire(blocking, timeout):
            return False
        self._who = threading.get_ident()
        return True

    def release(self):
        try:
            if _PG_CONN is not None:
                _PG_CONN.put_down(leaving=True)     # before the next writer gets in, so that it finds this one
        finally:
            self._who = None
            self._l.release()

    def locked(self):
        return self._l.locked()

    def mine(self):
        """Whether this thread has the lock."""
        return self._who == threading.get_ident()


_lock = _WriteLock()
SESSIONS = {}          # token -> {uid, exp}
SESSION_TTL = int(os.environ.get("SESSION_TTL_SEC", str(12 * 3600)))   # 12h

# ---------------------------------------------------------------------------
# THE CUTOVER. One constant, and the whole of what "v2 is the app now" means.
#
# False: "/" is v1, v2 is a second app at /v2/ whose worker the BROWSER caps at
#        that directory. This is how v2 was built -- a tester opening it could
#        not touch the live app, because the cap is the browser's rule and not
#        ours.
# True:  "/" is v2. Its worker is allowed to control the root, which is the
#        only way the app works offline there, and v1 stays reachable at
#        /index.html as the way back.
#
# It is a constant and not an env var on purpose: the value is in git history,
# `scripts/check-v2-isolation.sh` reads it and asserts a DIFFERENT set of
# invariants on each side, and turning it back is a one-line revert rather than
# a dashboard someone has to remember the state of.
#
# What it must never be is flipped on its own. Everything below that reads it
# was written for both values; the checks enforce both.
V2_AT_ROOT = True


_RETIRE_V2_SW = b"""/* Served in place of v2/sw.js while NEXT_AT_ROOT=1 (sync_server.py): retires v2's worker. */
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys()
      .then(function (keys) { return Promise.all(keys.filter(function (k) { return k.indexOf('garage-saathi-v2-') === 0; }).map(function (k) { return caches.delete(k); })); })
      .then(function () { return self.registration.unregister(); })
      .then(function () { return self.clients.matchAll({ type: 'window' }); })
      .then(function (list) { list.forEach(function (c) { try { c.navigate(c.url); } catch (err) {} }); })
  );
});
"""


def _next_at_root():
    """Saathi Next answers "/" only when NEXT_AT_ROOT=1 is in the environment. Read per request, not at import, so
    the switch is the process's environment and nothing else (test_next_serve.py turns it on and off)."""
    return os.environ.get("NEXT_AT_ROOT", "") == "1"


def _build_id():
    """The deployed commit, short -- what /health reports as `commit`. Written into
    v2's page AND v2's worker as they are served, and sent with every file of v2
    as X-GS-Build (see _serve_static), so only the characters a commit id can have
    get through.

    With no commit -- a local server, a test, a deploy made from a folder rather
    than from a push -- the build is named by what is in v2/: "dev-" and a digest
    of every file there. Round 2b: v2's worker keeps one build whole and is
    replaced only when its own bytes change, and its bytes carry this id. A
    constant "dev" would have pinned every such device to the first build it
    ever saw."""
    raw = (os.environ.get("VERCEL_GIT_COMMIT_SHA") or "")[:7]
    return re.sub(r"[^0-9A-Za-z._-]", "", raw) or ("dev-" + _v2_digest())


# What _v2_digest last read: the files' names, times and sizes, and the digest of
# their bytes. A request reads the bytes again only when one of those changed.
_V2_DIGEST = {"sig": None, "hex": ""}


def _v2_digest():
    """Ten hex characters of a SHA-1 over every file under v2/ (its path, then its
    bytes), in a fixed order. Dot-files are left out, as _serve_static never serves
    them."""
    base = os.path.join(APP_ROOT, "v2")
    files = []
    for dirpath, dirnames, filenames in os.walk(base):
        dirnames[:] = sorted(d for d in dirnames if not d.startswith("."))
        for name in sorted(filenames):
            if name.startswith("."):
                continue
            full = os.path.join(dirpath, name)
            try:
                st = os.stat(full)
            except OSError:
                continue
            files.append((os.path.relpath(full, base), st.st_mtime_ns, st.st_size))
    sig = tuple(files)
    if sig != _V2_DIGEST["sig"]:
        h = hashlib.sha1()
        for rel, _mt, _sz in files:
            h.update(rel.encode("utf-8", "replace") + b"\0")
            try:
                with open(os.path.join(base, rel), "rb") as fh:
                    h.update(fh.read())
            except OSError:
                pass
            h.update(b"\0")
        _V2_DIGEST["sig"], _V2_DIGEST["hex"] = sig, h.hexdigest()[:10]
    return _V2_DIGEST["hex"]
# CORS allow-list. Default = the production PWA (GitHub Pages) only; any
# localhost/127.0.0.1 port is also allowed for dev. Override with ALLOWED_ORIGIN
# env: a comma-separated list of exact origins, or "*" to allow any (not for prod).
PROD_ORIGIN = "https://bhuwangarg.github.io"
_env_origin = os.environ.get("ALLOWED_ORIGIN", "").strip()
if _env_origin == "*":
    ALLOWED_ORIGINS = "*"
elif _env_origin:
    ALLOWED_ORIGINS = [o.strip().rstrip("/") for o in _env_origin.split(",") if o.strip()]
else:
    ALLOWED_ORIGINS = [PROD_ORIGIN]
_LOCALHOST_ORIGIN = re.compile(r"^http://(localhost|127\.0\.0\.1)(:\d+)?$")
# The packaged iOS/Android app serves its bundled shell from a fixed synthetic
# origin — capacitor://localhost on iOS, https://localhost on Android — and
# sends it on every sync request. Without these the native apps get a CORS
# failure on /auth/login and never sync at all. These are not addressable by a
# remote site: a page would have to be served from the device's own localhost
# to claim one, the same assumption the http://localhost dev rule already makes.
_NATIVE_APP_ORIGIN = re.compile(r"^(capacitor|ionic)://localhost$|^https://localhost$")

def cors_origin_for(origin):
    """Echo the request Origin when it's allowed (so other sites are blocked);
    otherwise fall back to the production origin (a browser from a disallowed
    site then sees a mismatch and blocks the response)."""
    if ALLOWED_ORIGINS == "*":
        return origin or "*"
    if origin:
        o = origin.rstrip("/")
        if o in ALLOWED_ORIGINS or _LOCALHOST_ORIGIN.match(o) or _NATIVE_APP_ORIGIN.match(o):
            return origin
    return ALLOWED_ORIGINS[0]
# Launch hardening knobs (safe defaults preserve dev behaviour):
#   ENABLE_DEMO_SEED=1  → seed the demo staff accounts (local testing only)
#   ENABLE_DEMO_SEED=0  → also DELETE demo accounts still on their published PINs
#   MAX_UPLOAD_MB       → reject oversized photo uploads (DoS guard)
#   ANTHROPIC_API_KEY   → enables the server-side /ai proxy (keeps the key off devices)
#
# The demo seed used to be ON unless the variable said "0". Its PINs are written
# in this file, the repo is public, and one of the accounts is an owner — so a
# deployment that simply never set the variable handed owner authority to anyone
# who read the source. Off unless asked for, and a published demo PIN is refused
# at login whenever the seed is not explicitly on (see _published_demo_pin).
_DEMO_SEED_ENV = os.environ.get("ENABLE_DEMO_SEED", "").strip()
ENABLE_DEMO_SEED = _DEMO_SEED_ENV == "1"
PURGE_DEMO_USERS = _DEMO_SEED_ENV == "0"
# GPS safety/misuse detection thresholds (configurable).
OVERSPEED_KPH = float(os.environ.get("OVERSPEED_KPH", "80"))
HARSH_DROP_KPH = float(os.environ.get("HARSH_DROP_KPH", "30"))   # speed drop in one push interval
IDLE_MIN = int(os.environ.get("IDLE_MIN", "15"))                  # engine-on, not moving, minutes
NIGHT_START_IST, NIGHT_END_IST = 23, 5                            # night-movement window (IST)

# Web push (VAPID). Public key is safe to ship to the browser; the private key
# stays server-side (local .vapid_private.pem, or the VAPID_PRIVATE_KEY env var).
VAPID_PUBLIC = os.environ.get("VAPID_PUBLIC", "BPbZL6mTam86eXAc8zT4vDCnP-0huKTqogZVEWjkUrhEkpIIS-V_kdFC9o78Ibu55ln7QSqUaoVT0Uq7lWX7-r8")
VAPID_SUBJECT = os.environ.get("VAPID_SUBJECT", "mailto:mahalaxmitravels96@gmail.com")
try:
    from pywebpush import webpush   # installed via requirements.txt on the host
    _WEBPUSH = True
except Exception:
    _WEBPUSH = False

def _vapid_pem_path():
    # 1) local dev file, or 2) a host-mounted secret file named vapid_private.pem
    #    (at /etc/secrets/…), or 3) the VAPID_PRIVATE_KEY env var — which is how
    #    the Vercel deployment supplies it, since it mounts no secret files.
    for p in (".vapid_private.pem", "/etc/secrets/vapid_private.pem"):
        if os.path.exists(p):
            return p
    pem = os.environ.get("VAPID_PRIVATE_KEY", "")
    if pem:
        out = "/tmp/vapid_private.pem"
        part = "%s.%s" % (out, uuid.uuid4().hex)
        with open(part, "w") as f:
            f.write(pem.replace("\\n", "\n"))
        os.replace(part, out)       # whole at once: an alert on its way to another phone reads it at this moment
        return out
    return None
# Vercel caps a serverless request body at ~4.5 MB, and photos arrive as base64
# data URLs in the JSON body. Clamp the default there so an oversized photo gets a
# clear 413 from us instead of an opaque platform error the app cannot explain.
_ON_VERCEL = bool(os.environ.get("VERCEL"))
MAX_UPLOAD_BYTES = int(os.environ.get("MAX_UPLOAD_MB", "4" if _ON_VERCEL else "8")) * 1024 * 1024
# Any request body. Photos arrive as base64 inside JSON, so allow the upload cap
# plus that encoding's overhead, and never less than a large sync batch needs.
MAX_REQUEST_BYTES = max(MAX_UPLOAD_BYTES * 4 // 3 + 64 * 1024, 6 * 1024 * 1024)
# Records in one /push. The app sends at most 250 and a restore 200; one request
# holds the server's write lock for its whole batch.
MAX_PUSH_RECORDS = int(os.environ.get("MAX_PUSH_RECORDS", "1000"))
# A ceiling in bytes as well as in records. 1,000 records of inline photo data
# is a different request from 1,000 rows of text, and the platform's own limit
# answers with a bare 413 that says nothing. Refused before the body is read.
MAX_PUSH_BYTES = int(os.environ.get("MAX_PUSH_MB", "6")) * 1024 * 1024

# ---- Rate limiting on the sync endpoints ---------------------------------
#
# What this guards against is not an attacker. It is one phone stuck in a retry
# loop: on a per-request serverless bill that is a runaway cost with nobody
# watching, and the first anybody learns of it is the invoice.
#
# The ceilings sit well above what a working device does. A client tick is
# every four seconds, so a busy phone makes about fifteen pulls a minute and a
# push with them; 120 a minute is eight times that. Anything above it is a loop,
# not a person. Uploads are rarer and bigger, so they get their own hourly
# ceiling.
#
# Keyed on the USER, never the IP: the yard shares one wifi, and an IP limit
# would stop every conductor because one phone was stuck.
# ---- The wire protocol's version ----------------------------------------
#
# Phones update lazily: a conductor who does not reopen the app for three weeks
# is still calling whatever this server exposes today. So the endpoints may
# never change shape in place — a breaking change has to arrive as /v2 while
# /v1 keeps answering the old builds until they have all come back.
#
# /v1/<path> is accepted NOW, as an alias for the bare path, so that door
# exists before it is needed. Old clients keep calling /pull and /push and are
# unaffected; nothing has to be coordinated.
# ---- The schema's version ------------------------------------------------
#
# The schema is built by idempotent CREATE/ALTER at boot, which has been enough
# because every change so far has been an added table or an added column. The
# first change that is NOT additive — a column whose type moves, a table that
# splits — needs to know what it is starting from, and by then it is too late
# to start recording it. Bump this whenever the shape changes; the server
# writes it down and says so in the log when it moves.
# 2: records.heard (_heard_col). 3: alertsubs.
SCHEMA_VERSION = 3

PROTOCOL_VERSION = 1
_VERSIONED = re.compile(r"^/v(\d+)(/.*)$")


def _strip_version(path):
    """('/pull', 1) for '/v1/pull'; ('/pull', None) for '/pull'.

    An unknown version is left alone so it 404s rather than being silently
    served the current shape — answering /v9 with v1 data is how a future
    client gets quietly wrong answers."""
    m = _VERSIONED.match(path)
    if not m:
        return path, None
    want = int(m.group(1))
    if want != PROTOCOL_VERSION:
        return path, want
    return m.group(2), want


# ---- The new app's own answers (round 2c, 26 Nov 2026) -------------------
#
# Every GET the new app makes is asked at /v2/data<path> and answered here exactly
# as <path> -- the same handler, the same session checks -- and never kept by any
# cache (Cache-Control: no-store, in Handler._send). Why: the old app's worker
# (sw.js) takes "/" when the old app is opened last on a device, answers every
# same-origin GET from its cache BY ADDRESS, not by who asks, and keeps whatever it
# fetches. On a PC with both apps open, a mechanic signing in to the new app after
# the owner was handed the owner's pull answers, crew salaries and all (the audit's
# x4, evidence/round2c-check). That worker leaves alone anything under /v2/.
#
# Only these paths: anything else under /v2/data/ is not found. The new app's POSTs
# keep their own paths (no worker keeps a POST), and none of these paths takes one.
# The plain paths are answered as before: the old app asks them, and so does a page
# of the new app from before this round until it moves. /v2/data is the new app's
# directory, not protocol version 2: /v2/pull is still not found (_strip_version).
# Mapped in parse_request, after the live host's __p, so a request through Vercel's
# rewrite is mapped as a direct one.
OWN_ANSWER_PREFIX = "/v2/data"
OWN_ANSWER_ROUTES = frozenset((
    "/pull", "/my/coaching", "/my/reviews", "/gps", "/gps/latest", "/gps/fleet", "/challans",
    "/health", "/roster",
    "/crew/reviews",      # round 6b: the server's trace of every review, for the logins that read crew performance
    "/bus/now", "/bus/day", "/bus/fix",   # bus timing: owner and supervisor (docs/v2/plan/bus-timing-ui.md 0.3)
    "/changelog",         # 16 Dec: who changed what, the owner's alone (saathi-next-changelog-ui.md)
    "/insurance/active",  # which buses are in service, for the logins that keep the insurance policies
    "/push/vapid",        # the key a browser needs before it can be sent an alert (saathi-next-follow-up-ui.md section 5)
    "/hazri/month",       # an older month of the crew hazri: its three roles (crew-hazri-contract.md §10.2)
))


def _own_answer_path(path):
    """'/pull?since=0' for '/v2/data/pull?since=0'; None for anything else."""
    bare, sep, query = path.partition("?")
    if not bare.startswith(OWN_ANSWER_PREFIX + "/"):
        return None
    rest = bare[len(OWN_ANSWER_PREFIX):]
    if rest not in OWN_ANSWER_ROUTES:
        return None
    return rest + sep + query


# ---- Feature flags -------------------------------------------------------
#
# Every change has been live for every role the moment it deployed. For a fleet
# that runs at night that is the wrong default for anything risky: the only
# control was a rollback, which takes back the good with the bad.
#
# Flags are OFF unless named in FEATURE_FLAGS (comma-separated, set in Vercel —
# no redeploy to flip one). The server hands the list to the client on /pull,
# and the client's flagOn() defaults to false, so a flag that nobody set behaves
# exactly as the code did before flags existed.
def feature_flags():
    raw = os.environ.get("FEATURE_FLAGS", "")
    return sorted({f.strip() for f in raw.replace(";", ",").split(",") if f.strip()})


RL_SYNC_PER_MIN = int(os.environ.get("RL_SYNC_PER_MIN", "120"))
RL_UPLOAD_PER_HOUR = int(os.environ.get("RL_UPLOAD_PER_HOUR", "240"))
RATE_LIMIT_OFF = os.environ.get("RATE_LIMIT_OFF") == "1"   # escape hatch, no redeploy needed
ANTHROPIC_API_KEY = os.environ.get("ANTHROPIC_API_KEY", "").strip()

# Login brute-force protection: lock a user (and the source IP) after too many
# failed PIN attempts inside a rolling window.
MAX_FAILS = int(os.environ.get("MAX_LOGIN_FAILS", "5"))        # per user (strict)
# Per-IP backstop is generous: a whole garage of staff shares one public IP, so
# this must only catch a runaway script, not normal fat-fingering.
MAX_IP_FAILS = int(os.environ.get("MAX_IP_FAILS", "50"))
# 5 minutes, not 15. The app no longer shows a countdown, so it can only say
# "try again in a few minutes" — and that has to be true. 5 tries per 5 min is
# one attempt a minute sustained: working through all 10,000 four-digit PINs
# would take about a week of uninterrupted attack, so this still makes the PIN
# a credential while no longer stranding a storekeeper who fat-fingered it.
LOCK_WINDOW = int(os.environ.get("LOGIN_LOCK_SEC", "300"))     # 5 min
# How long a sign-in waits, on Postgres, for the locks it needs to put its time on the roster record
# (_stamp_login_pg). A one-record push takes 4 to 12 ms in all, the locks held for part of it (measured on
# the fleet fixture, local Postgres), so a sign-in beside ordinary traffic still stamps; one beside a batch
# of hundreds of records goes without, and the next sign-in stamps it.
LOGIN_STAMP_WAIT_MS = 100
# How many reverse proxies sit in front of a standalone server (0 = none: use the
# socket address). Ignored on Vercel, which supplies the client address itself.
TRUSTED_PROXY_HOPS = int(os.environ.get("TRUSTED_PROXY_HOPS", "0"))

# Mirrors the client seed so the same demo PINs work against the server.
SEED_USERS = [
    ("u-owner", "Bhuwan (Owner)", "owner", "1111"),
    ("u-sup", "Vajid (Supervisor)", "supervisor", "2222"),
    ("u-store", "Suresh (Store)", "store", "3333"),
    ("u-m1", "Mukesh", "mechanic", "0001"),
    ("u-m2", "Imran", "mechanic", "0002"),
    ("u-m3", "Vijay", "mechanic", "0003"),
    ("u-d1", "Ramlal (Driver)", "driver", "0010"),
]


class _PgCursor:
    """The slice of sqlite3's cursor the server actually uses."""

    def __init__(self, cur):
        self._cur = cur

    def fetchone(self):
        try:
            return self._cur.fetchone()
        except Exception:
            return None          # a statement that returns no rows (INSERT/DELETE)

    def fetchall(self):
        try:
            return self._cur.fetchall()
        except Exception:
            return []


class _PgConn:
    """sqlite3-shaped facade over psycopg.

    Every query in this file was written against sqlite3: `conn.execute()` returns
    something fetchable and `?` marks a parameter. psycopg wants an explicit cursor
    and `%s`. Translating here keeps ONE set of SQL rather than two dialects that
    drift apart — the statements themselves are already portable now that the
    INSERT OR REPLACEs are ON CONFLICT.

    One connection per transaction, and the socket kept for the next one: /pull
    runs on a 4-second timer on every device, and opening a fresh Postgres
    connection per request would be both slow and a good way to exhaust Supabase's
    connection limit. A thread is given one by its first statement and keeps it
    until close(), which commits and hands it on; under _lock, until the lock is
    left. Whatever a request still has when it ends goes back too (release()).

    It was kept from a request's first statement to its last until 22 Dec, through
    everything a request does in between that is not the database: reading a photo
    a phone was still sending, standing in the queue for _lock (_WriteLock).

    It was one connection for the whole process, and `python sync_server.py`
    serves each request on a thread of its own, so every request in flight was
    in ONE transaction: a request's close() committed another's half-done push,
    and a request's failed statement rolled back another's push, which went on
    to answer `applied: N` (server-bugs report, D1 -- the failing request needed
    no login at all).
    """

    # Spare connections kept open once a burst of requests is over. A Vercel
    # instance serves one request at a time and reuses one; a threaded server
    # keeps a few, and opens more only while more requests overlap.
    KEEP_IDLE = 4
    # ...but never more than MAX_OPEN at once, spares and all, and one besides for
    # the thread that has _lock. Nothing bounded it: 24 polls at once on a threaded
    # server opened 13 new Postgres sessions (review of 18 Dec, R2-6), and each is
    # one of the client slots Supabase limits. A request past it waits for a
    # connection to be handed back, which for a poll is a few milliseconds.
    MAX_OPEN = max(1, int(os.environ.get("PG_MAX_CONNS", "8")))
    # If none is handed back in this long, the request is told so (DatabaseBusy)
    # and the log says it. One more used to be opened for it after 5 s, so that a
    # stall did not turn into an outage; but it made one, by taking every
    # connection the database allows from every other container too (_WriteLock).
    # A phone gives a small push 15 s and a poll longer; what it was sending it keeps.
    WAIT_SEC = 20.0

    def __init__(self, dsn):
        import psycopg
        self._psycopg = psycopg
        self._idle = psycopg.pq.TransactionStatus.IDLE
        self._dsn = dsn
        self._mine = threading.local()
        self._spare = []
        self._spare_lock = threading.Lock()
        # Notified when a connection is handed back or closed.
        self._freed = threading.Condition(self._spare_lock)
        self._waiting = 0
        self._opening = 0
        self._writers = None            # the one given to the thread that has _lock
        # Every connection opened that still exists. Weak, so that one whose
        # thread ended without handing it back (psycopg closes it as it goes)
        # stops counting against MAX_OPEN instead of keeping its place for good.
        self._made = weakref.WeakSet()
        # Opened here, so an unreachable database fails at db() as it always has.
        self._c = self._open()

    @property
    def _c(self):
        """This thread's connection: the one it holds, else one from _take()."""
        c = getattr(self._mine, "c", None)
        if c is None:
            self._mine.c = c = self._take()
        return c

    @_c.setter
    def _c(self, c):
        self._mine.c = c

    def _out(self):
        """Connections requests have or are opening, but for the one of the thread
        that has _lock. Call with _spare_lock held."""
        return self._opening + sum(1 for c in self._made
                                   if not c.closed and c is not self._writers and c not in self._spare)

    def _take(self):
        """A spare, else a new connection. At once for the thread that has _lock:
        whoever has a connection may be waiting for that lock, so it must never be
        the other way round as well. Any other thread waits while MAX_OPEN are out,
        WAIT_SEC at most, and is refused after that."""
        writing = _lock.mine()
        with self._freed:
            if not writing:
                # A request turned away once is not made to wait again by its next
                # statement: much of what is asked here is best effort, and goes on.
                until = time.monotonic() + (0 if getattr(self._mine, "refused", False) else self.WAIT_SEC)
                while self._out() >= self.MAX_OPEN:
                    left = until - time.monotonic()
                    if left <= 0:
                        self._mine.refused = True
                        print("Postgres: none of %d connections handed back in %g s; a request was turned away"
                              % (self._out(), self.WAIT_SEC))
                        raise DatabaseBusy("no database connection was free")
                    self._waiting += 1
                    try:
                        # Half a second at most: a connection that went with its
                        # thread is not handed back, and notifies nobody.
                        self._freed.wait(min(left, 0.5))
                    finally:
                        self._waiting -= 1
            if self._spare:
                c = self._spare.pop()
                if writing:
                    self._writers = c
                return c
            if not writing:
                self._opening += 1
        try:
            return self._open()
        finally:
            if not writing:
                with self._freed:
                    self._opening -= 1
                    self._freed.notify()

    def release(self):
        """The request on this thread is over: its connection goes back for the
        next one, if it still has one."""
        self._mine.refused = False
        self._hand_back()

    def put_down(self, leaving=False):
        """Hand this thread's connection back if no transaction is open on it: before it
        queues for _lock, and as it leaves the lock. With one open it keeps it, as any
        request does, and is counted among them once it has left the lock."""
        c = getattr(self._mine, "c", None)
        if c is None:
            return
        if c.closed or c.info.transaction_status == self._idle:
            self._hand_back()
        elif leaving:
            with self._freed:
                self._writers = None

    def _hand_back(self):
        """This thread's connection goes to the spares or to whoever waits for one.
        Anything left uncommitted on it is rolled back first, as SQLite does with a
        connection that is dropped -- a request commits what it means to keep, and
        every write in this file does."""
        c = getattr(self._mine, "c", None)
        self._mine.c = None
        if c is None:
            return
        try:
            if not c.closed and c.info.transaction_status != self._idle:
                c.rollback()
            keep = not c.closed
        except Exception:
            keep = False
        with self._freed:
            if c is self._writers:
                self._writers = None
            # A request waiting for a connection takes this one, rather than
            # this one being closed and that one opening its own.
            if keep and len(self._spare) < max(self.KEEP_IDLE, self._waiting):
                self._spare.append(c)
                self._freed.notify()
                return
        try:
            c.close()
        except Exception:
            pass
        with self._freed:
            self._freed.notify()

    def _open(self):
        # prepare_threshold=None disables psycopg's automatic PREPARE. Supabase's
        # pooler on port 6543 runs PgBouncer in transaction mode, where a prepared
        # statement can be issued on one backend and executed on another — the
        # classic "prepared statement does not exist" failure. Harmless on a direct
        # connection, required through the pooler, which is what serverless needs.
        c = self._psycopg.connect(self._dsn, autocommit=False, prepare_threshold=None)
        with self._spare_lock:
            self._made.add(c)
            if _lock.mine():
                self._writers = c
        return c

    def _reconnect(self):
        try:
            self._c.close()
        except Exception:
            pass
        self._c = self._open()

    def _run(self, q, params):
        cur = self._c.cursor()
        cur.execute(q, tuple(params))
        return _PgCursor(cur)

    def _abort(self):
        """End a transaction that failed. Rolled back, the connection serves the next
        one; a broken connection cannot be, so it is closed and the next statement
        opens a new one."""
        try:
            self._c.rollback()
        except Exception:
            try:
                self._c.close()
            except Exception:
                pass

    def execute(self, sql, params=()):
        q = sql.replace("?", "%s")
        if self._c.closed:
            self._reconnect()
        fresh = self._c.info.transaction_status == self._idle
        try:
            return self._run(q, params)
        except Exception:
            # Postgres ends the whole transaction when one statement in it fails,
            # and a dropped socket takes it too. This used to reconnect and re-run
            # just the failed statement, so push() carried on without whatever the
            # transaction had already written, committed the rest and answered
            # `applied: N` (server-bugs report, D1). The caller has to hear it:
            # the transaction is rolled back and the error goes up, and a phone
            # whose push fails keeps its outbox and sends the batch again.
            if not (fresh and self._c.broken):
                self._abort()
                raise
        # A dropped connection (Supabase idles them out) under a statement that
        # opened no transaction: nothing was written on it, so the statement runs
        # once more on a new connection rather than failing the request.
        self._reconnect()
        try:
            return self._run(q, params)
        except Exception:
            self._abort()
            raise

    def aside(self, stmts):
        """Statements, [(sql, params)], whose failure must not take the transaction with it: behind a savepoint. For
        execute() a failure ends the transaction, which is right for a record and wrong for a line about one (the
        change log). The error goes up all the same; what was written before the savepoint stands. A connection that
        broke is no such failure: then the commit that follows fails, and says so."""
        # Not through execute(): that ends the transaction when the savepoint cannot be set, and the commit after it
        # would have nothing in it and still say that all is well.
        self._run("SAVEPOINT aside", ())
        try:
            for sql, params in stmts:
                self._run(sql.replace("?", "%s"), params)
            self._run("RELEASE SAVEPOINT aside", ())
        except Exception:
            if not self._c.closed:
                self._run("ROLLBACK TO SAVEPOINT aside", ())
            raise

    def commit(self):
        if getattr(self._mine, "c", None) is None:
            return                      # nothing was asked of the database since the last close()
        try:
            if self._c.info.transaction_status == self._psycopg.pq.TransactionStatus.INERROR:
                # Postgres takes COMMIT for a failed transaction as ROLLBACK, and says nothing.
                raise RuntimeError("a statement of this transaction failed: nothing of it can be committed")
            self._c.commit()
        except Exception:
            self._abort()
            raise

    def rollback(self):
        """Roll back what this thread has open, if anything. It opens no connection to do it."""
        c = getattr(self._mine, "c", None)
        if c is not None and not c.closed and c.info.transaction_status != self._idle:
            self._abort()

    def close(self):
        """Commit, and hand the connection on. Under _lock it is kept: the next db() in the same block goes on with it."""
        self.commit()
        if not _lock.mine():
            self._hand_back()


# --------------------------- static PWA hosting ----------------------------
# On Vercel the frontend is served BY this function rather than from the CDN.
# Vercel builds the Python function and, with no framework detected, produces no
# static output — index.html/app.js/sw.js simply are not in the deployment, so
# every asset fell through here and 404'd. Serving them from the function keeps
# the repo layout intact (predeploy-gate.sh, mobile/build-www.mjs and the Android
# workflow all read the root) and behaves the same on Vercel and locally.
APP_ROOT = os.path.dirname(os.path.abspath(__file__))
_CTYPES = {
    ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8",
    ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml",
    ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
    ".ico": "image/x-icon", ".woff2": "font/woff2", ".map": "application/json",
}
# Only these are ever served. An allow-list, so a stray file at the repo root can
# never be published by accident — sync.db and the VAPID key live here too.
_STATIC_OK = {".html", ".js", ".css", ".webmanifest", ".svg", ".png",
              ".jpg", ".jpeg", ".ico", ".woff2"}
# `.json` used to be on the list, and crew-removal backups (real Aadhaar and
# licence numbers) are .json files written into this same folder — a standalone
# server served them to anyone who guessed the timestamped name. The app loads no
# .json. Tooling and platform folders, and dot-files, are never served either.
_STATIC_DENY_DIRS = {"scripts", "mobile", "api", "uploads", "__pycache__", "node_modules", "redpro-extension"}


def _redact(msg):
    """Strip credentials out of a driver error before it reaches /health."""
    return re.sub(r"://[^@\s]*@", "://***@", str(msg))[:300]


def db_probe():
    """Actually run a query. dbMode said "postgres" whenever DATABASE_URL was set,
    which is not the same as the database being reachable — /health looked healthy
    while every write failed and login returned 500. Report what a round-trip does,
    not what the configuration implies."""
    try:
        c = db()
        c.execute("SELECT 1").fetchone()
        c.close()
        return True, None
    except Exception as e:
        return False, "%s: %s" % (type(e).__name__, _redact(e))


def _pg_host():
    """Host of DATABASE_URL for /health. Parsed rather than printed, so a password
    can never leak into a public endpoint."""
    if not _USE_PG:
        return None
    try:
        u = urlparse(DATABASE_URL)
        return "%s:%s" % (u.hostname or "?", u.port or 5432)
    except Exception:
        return "unparseable"


_PG_CONN = None
# A failing database must not be retried on every single request. /health probes
# the connection, the uptime cron pings /health, and every device polls /pull on a
# 4-second timer — with bad credentials that becomes a stream of failed logins,
# which is exactly what trips Supabase's pooler circuit breaker
# ("too many authentication failures, new connections are temporarily blocked").
# The breaker then hides whether the credentials were ever fixed. So remember a
# failure briefly and re-raise it without touching the network.
_PG_FAIL_AT = 0.0
_PG_FAIL_MSG = ""
PG_RETRY_AFTER = float(os.environ.get("PG_RETRY_AFTER_SEC", "20"))
_TURSO_OK = None   # None = not yet probed, True = auth works, False = failed → SQLite

def _connect():
    """A SQLite-compatible connection — Turso (remote, persistent) when configured
    AND reachable, otherwise the local SQLite file. libsql.connect() is lazy (it
    authenticates on the first query), so we probe once with SELECT 1: a bad token
    then fails HERE and we fall back cleanly instead of crashing mid-request."""
    global _TURSO_OK, _PG_CONN
    if _USE_PG:
        global _PG_FAIL_AT, _PG_FAIL_MSG
        if _PG_CONN is None:
            waited = time.time() - _PG_FAIL_AT
            if _PG_FAIL_MSG and waited < PG_RETRY_AFTER:
                raise DatabaseUnavailable(
                    "%s (cached %ds ago; not retrying for another %ds so a bad "
                    "credential cannot flood the pooler)"
                    % (_PG_FAIL_MSG, int(waited), int(PG_RETRY_AFTER - waited)))
            try:
                _PG_CONN = _PgConn(DATABASE_URL)
                _PG_FAIL_MSG = ""
            except Exception as e:
                _PG_FAIL_AT = time.time()
                _PG_FAIL_MSG = ("DATABASE_URL is set but Postgres is unreachable: %s" % e)
                raise DatabaseUnavailable(
                    "%s\nRefusing to fall back to a local SQLite file — writes made "
                    "against it would be stranded once Postgres returns." % _PG_FAIL_MSG)
        return _PG_CONN
    if _USE_TURSO and _TURSO_OK is not False:
        try:
            import libsql_experimental as libsql
            conn = libsql.connect(database=TURSO_URL, auth_token=TURSO_TOKEN)
            if _TURSO_OK is None:
                conn.execute("SELECT 1")          # force auth now (one-time probe)
                _TURSO_OK = True
                print("Turso connected OK (persistent).")
            return conn
        except Exception as e:
            _TURSO_OK = False
            if not _ALLOW_FALLBACK:
                raise DatabaseUnavailable(
                    "Turso is configured (TURSO_URL + TURSO_AUTH_TOKEN) but unreachable: %s\n"
                    "Refusing to serve from an empty local SQLite file — writes made against it "
                    "would be stranded when Turso comes back.\n"
                    "Fix the credentials, or unset TURSO_URL/TURSO_AUTH_TOKEN to run on the "
                    "mounted disk at %s, or set ALLOW_SQLITE_FALLBACK=1 to override." % (e, DB))
            print("WARNING: Turso unavailable — falling back to local SQLite "
                  "(ALLOW_SQLITE_FALLBACK=1 was set):", e)
    c = sqlite3.connect(DB)
    c.create_function("regexp_replace", 4, lambda text, what, by, _all: text and re.sub(what, by, text))   # for _no_photos
    return c


# A photo kept as text inside a record. Photos went there until they had a store of their own, and still do when that
# store cannot be reached. They are nearly all the weight of the job cards and the crew bank, and most of what reads those
# lists never looks at one.
_PHOTO = '"data:image/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]*"'


def _no_photos(c):
    """The column `data` with "data:" in place of every photo inside it, so that the photos stay in the database. What is
    read this way is to be looked at and never written back. Turso has no such function: from there it comes whole."""
    if not isinstance(getattr(c, "over", c), (_PgConn, sqlite3.Connection)):
        return "data"
    return "regexp_replace(data, '%s', '\"data:\"', 'g')" % _PHOTO


def _find(c):
    """The function that says where one text stands in another, 0 when it does not: each database has its own name for it."""
    return "strpos" if isinstance(c, _PgConn) else "instr"


def _heard_col(c):
    """The column of `records` a record's sendings are kept in (_hear, contract 4.7): "heard", added here to a table from
    before it. "NULL" if it cannot be: then no sending is told from another, and push() judges a record by its base and
    touched alone. Looked for before it is added, because ALTER waits for whoever is reading the table and holds up
    everybody behind it whether or not the column is there; two seconds of that, and a later push tries again
    (_heard_again)."""
    look, why = "SELECT heard FROM records LIMIT 0", None
    for sql in (look, "ALTER TABLE records ADD COLUMN heard TEXT", look):       # again: another container was first
        try:
            c.commit()                       # a statement that fails on Postgres takes the open transaction with it
            if sql != look and isinstance(c, _PgConn):
                c.execute("SET LOCAL lock_timeout = 2000")
            c.execute(sql)
            c.commit()
            return "heard"
        except Exception as e:
            why = why if sql == look else e
    print("records.heard is missing and could not be added: %s" % _redact(why))
    return "NULL"


_HEARD_COL = "NULL"                          # until db() has looked
_HEARD_AT = 0.0                              # when that was
_HEARD_AGAIN_SEC = 60


def _heard_again(c):
    """Look for the column again in a container that could not add it when it started, once a minute at most. It never
    did, and for as long as it lived it told no sending from another, beside containers that do: a value put back after
    a lost answer could stay changed (review of 22 Dec, SRV-4). For push(), before its transaction begins."""
    global _HEARD_COL, _HEARD_AT
    if _HEARD_COL != "heard" and time.monotonic() - _HEARD_AT >= _HEARD_AGAIN_SEC:
        _HEARD_AT = time.monotonic()
        _HEARD_COL = _heard_col(c)


def db():
    global _SCHEMA_OK, _HEARD_COL, _HEARD_AT
    c = _connect()
    if not _SCHEMA_OK:                      # create the schema once per process
        c.execute("""CREATE TABLE IF NOT EXISTS records(
            store TEXT, id TEXT, data TEXT, updatedAt BIGINT, rev BIGINT, heard TEXT,
            PRIMARY KEY(store, id))""")
        # Every /pull is "WHERE rev>cursor ORDER BY rev LIMIT n", and reads MAX(rev)
        # first to clamp the page. The primary key is (store, id), which answers
        # neither -- so both of those were a full scan of the whole records table,
        # on every request, from every device, every four seconds. Measured on a
        # fleet-sized table (81,680 rows): a poll that returns nothing because
        # nothing changed cost 94ms of pure scanning, and a hundred devices polling
        # every four seconds is 1,500 of those a minute -- 141 seconds of database
        # time per minute of clock. That is a database kept permanently past
        # saturation by devices asking "anything new?", which is why everything was
        # slow at once, why it got worse as the table grew, and why nothing ever
        # appeared as an error: no request failed, they all just queued.
        #
        # Two indexes because /pull has two shapes. The plain drain and the poll
        # filter `store NOT IN (...)`, which no index can satisfy, so they want rev
        # alone for the range and the ordering. The first-screen and deferred passes
        # filter `store IN (...)`, and (store, rev) turns those into one seek per
        # store instead of a scan: the pass that fills the home screen went 888ms ->
        # 195ms. The full first-sync drain went 2,359ms -> 536ms.
        #
        # CREATE INDEX on 80k rows takes a fraction of a second and blocks writes,
        # not reads, while it runs -- and IF NOT EXISTS makes it a no-op on every
        # cold start after the first.
        # Guarded, not because IF NOT EXISTS can be wrong, but because this runs on
        # every cold start in every container: two of them creating the same index
        # in the same moment can collide on Postgres, and an exception raised HERE
        # takes db() down and with it every request that container would serve. A
        # missing index is slow; a raising db() is an outage. So the index is
        # created on a best effort, and the production table gets it from the SQL
        # in DEPLOY.md instead -- CONCURRENTLY, so it never blocks a push either.
        for _ix in ("CREATE INDEX IF NOT EXISTS records_rev ON records(rev)",
                    "CREATE INDEX IF NOT EXISTS records_store_rev ON records(store, rev)"):
            try:
                c.execute(_ix)
            except Exception:
                pass
        _HEARD_COL, _HEARD_AT = _heard_col(c), time.monotonic()
        c.execute("""CREATE TABLE IF NOT EXISTS users(
            id TEXT PRIMARY KEY, name TEXT, role TEXT, salt TEXT, pin_hash TEXT)""")
        # When this account last authenticated. Without it two accounts with the
        # same name are indistinguishable, and deciding which of them to delete
        # means guessing — which is how you lock somebody out of their own app.
        # ALTER on an existing table, so a deployed database picks it up.
        try:
            c.execute("ALTER TABLE users ADD COLUMN last_login BIGINT")
        except Exception:
            pass
        c.execute("""CREATE TABLE IF NOT EXISTS pushsubs(
            endpoint TEXT PRIMARY KEY, sub TEXT, role TEXT, at BIGINT)""")
        # Private server-side key/value — NOT exposed via /pull (which only reads `records`).
        c.execute("""CREATE TABLE IF NOT EXISTS sys(k TEXT PRIMARY KEY, v TEXT)""")
        # Latest live GPS position per bus — persisted so the map survives restarts.
        c.execute("""CREATE TABLE IF NOT EXISTS gpslive(reg TEXT PRIMARY KEY, data TEXT, at BIGINT)""")
        # Failed logins. In a single long-running process an in-memory dict was
        # enough; across serverless containers each one would keep its own tally
        # and the 5-try lockout would effectively vanish — which matters a lot when
        # PINs are 4 digits and every crew account ships with 0000.
        c.execute("""CREATE TABLE IF NOT EXISTS loginfails(k TEXT, at BIGINT)""")
        c.execute("""CREATE INDEX IF NOT EXISTS loginfails_k ON loginfails(k)""")
        # One id per login attempt, so a successful attempt can remove exactly the
        # row it added (many attempts land in the same second).
        # Commit first: on Postgres a failing ALTER (column already there) rolls
        # back its transaction, which would drop anything not yet committed.
        try:
            c.commit()
        except Exception:
            pass
        try:
            c.execute("ALTER TABLE loginfails ADD COLUMN nonce TEXT")
        except Exception:
            pass
        # Logins switched off because the crew record says the person left or was
        # archived. Kept apart from `users` so a rehire only has to remove the row.
        c.execute("""CREATE TABLE IF NOT EXISTS disabledlogins(id TEXT PRIMARY KEY, at BIGINT)""")
        # AI proxy calls per user per day — the key is billed to the operator.
        c.execute("""CREATE TABLE IF NOT EXISTS aiusage(k TEXT PRIMARY KEY, n BIGINT)""")
        # One row per (bucket, user, time window). Old windows are swept rather
        # than kept — see _rate_ok.
        c.execute("""CREATE TABLE IF NOT EXISTS ratelimit(
            k TEXT PRIMARY KEY, n BIGINT, win BIGINT)""")
        # Record which schema this deploy expects, and say so when it changes.
        # Written after the CREATEs above, so it only lands if they succeeded.
        try:
            row = c.execute("SELECT v FROM sys WHERE k='schema_version'").fetchone()
            was = int(row[0]) if row and str(row[0]).isdigit() else 0
            if was != SCHEMA_VERSION:
                c.execute("INSERT INTO sys(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v",
                          ("schema_version", str(SCHEMA_VERSION)))
                print("schema version %d -> %d" % (was, SCHEMA_VERSION))
        except Exception as e:                       # never let bookkeeping stop a boot
            print("schema version note failed: %s" % type(e).__name__)
        try:
            c.commit()
        except Exception:
            pass
        _changelog_table(c)
        # The phones that are told of a bus at the gate or not safe to drive (_alert). `pushsubs`, above, knew a role
        # and not whose phone it was; nothing reads that one any more. Two containers that make this one in the same
        # moment can collide, and that must not stop a start.
        try:
            c.execute("""CREATE TABLE IF NOT EXISTS alertsubs(
                endpoint TEXT PRIMARY KEY, sub TEXT, uid TEXT, lang TEXT, mark TEXT, at BIGINT)""")
            c.commit()
        except Exception as e:
            print("alerts table: %s" % type(e).__name__)
        # Bus timing's server-only tables (bt_*): never records, never pulled.
        try:
            bustime_store.ensure_schema(c)
        except Exception as e:                       # a missing feature table must not stop a boot
            print("bus-timing schema skipped: %s" % type(e).__name__)
        # The sender's tables only once it is switched on, and before _close_tables below, which shuts them.
        if bus_track.settings(os.environ):
            try:
                bus_track.ensure_schema(c)
            except Exception as e:
                print("bus-track schema skipped: %s" % type(e).__name__)
        _close_tables(c)
        _SCHEMA_OK = True
    return c


_SECRET = None
def _session_secret():
    """Stable HMAC secret for signing session tokens. Persisted (Turso/SQLite) so
    tokens survive server restarts — fixes the cold-start 401 storm on Render free."""
    global _SECRET
    if _SECRET:
        return _SECRET
    with _lock:
        c = db()
        row = c.execute("SELECT v FROM sys WHERE k='session_secret'").fetchone()
        if row and row[0]:
            _SECRET = row[0]
        else:
            _SECRET = _secrets.token_hex(32)
            c.execute("INSERT INTO sys(k,v) VALUES('session_secret',?) "
                      "ON CONFLICT(k) DO UPDATE SET v=excluded.v", (_SECRET,))
            c.commit()
        c.close()
    return _SECRET


_R2_PROBE = {"at": 0.0, "ok": None, "err": None, "detail": None, "read": None}


def r2_config_hint():
    """Config mistakes that cannot be told apart from a network failure.

    A Cloudflare account id is 32 hex characters and forms the endpoint
    hostname. One character short — a copy-paste that dropped a digit — points
    at a host that does not exist, and the TLS handshake is refused: every
    upload fails with an SSLError that reads like a runtime problem, and did,
    for months, while /health happily reported the variable as SET."""
    acct = (R2_ACCOUNT_ID or "").strip()
    if not acct:
        return "R2_ACCOUNT_ID is not set"
    if not re.fullmatch(r"[0-9a-fA-F]{32}", acct):
        return ("R2_ACCOUNT_ID is %d characters; a Cloudflare account id is 32 hex characters"
                % len(acct))
    if not (R2_BUCKET or "").strip():
        return "R2_BUCKET is not set"
    if R2_PUBLIC_URL and not R2_PUBLIC_URL.startswith("http"):
        return "R2_PUBLIC_URL should start with https://"
    return None


def r2_probe(ttl=300):
    """Does the configured bucket actually answer? Cached, and metadata only.

    `r2Vars` on /health only ever said the env vars were SET. Every photo in the
    system was stored inline as a data URL, which means no upload ever returned
    a link — and nothing anywhere said why, because the failure is a print()
    into logs this plan cannot read. One HeadBucket per five minutes answers it
    from the outside. The error is reported as its class and S3 code (such as
    AccessDenied or NoSuchBucket), never a credential."""
    if not _USE_R2:
        return {"configured": False}
    hint = r2_config_hint()
    if hint:
        # No point in a network round trip when the settings cannot work.
        return {"configured": True, "ok": False, "error": "config", "hint": hint}
    now = time.time()
    if _R2_PROBE["at"] and now - _R2_PROBE["at"] < ttl:
        return {"configured": True, "ok": _R2_PROBE["ok"], "error": _R2_PROBE["err"],
                "detail": _R2_PROBE.get("detail"), "read": _R2_PROBE.get("read")}
    ok, err, detail = False, None, None
    try:
        _r2_client().head_bucket(Bucket=R2_BUCKET)
        ok = True
    except Exception as e:
        err = type(e).__name__
        try:
            code = (getattr(e, "response", None) or {}).get("Error", {}).get("Code")
            if code:
                err += ":" + str(code)[:40]
        except Exception:
            pass
        # The class alone said "SSLError" and no more. The message names the
        # actual cause (a missing CA bundle reads very differently from a wrong
        # endpoint); _redact strips anything credential-shaped.
        detail = _redact(e)[:200]
    # `ok` is the uploads' own client. Pictures are read by another (photo_store.read), and as long as the bucket's public
    # address is open, a picture that one cannot have still comes: nothing on any screen would say that it does not work,
    # until the day the bucket is closed. So it asks for a picture there is not: "not there" is a right answer.
    try:
        photo_store.read(R2_ACCOUNT_ID, R2_BUCKET, R2_ACCESS_KEY, R2_SECRET_KEY, "0" * 32 + ".jpg")
        read = "ok"
    except photo_store.NotThere:
        read = "ok"
    except photo_store.NoAnswer as e:
        read = str(e)
    _R2_PROBE.update(at=now, ok=ok, err=err, detail=detail, read=read)
    return {"configured": True, "ok": ok, "error": err, "detail": detail, "read": read}


def hash_pin(salt, pin):
    # surrogatepass: a PIN sent to /auth/login with half an emoji in it ("\ud83d" in its JSON) could
    # not be encoded, and the login was answered 500 (V2's report). It hashes now, to nothing any PIN
    # was ever set to, so it is a wrong PIN like any other. Every other string encodes as before.
    return hashlib.sha256((salt + str(pin)).encode("utf-8", "surrogatepass")).hexdigest()


def now_ms():
    return int(time.time() * 1000)


def _finite_only(v):
    """`v` with every NaN and infinity replaced by None."""
    if isinstance(v, float):
        return v if math.isfinite(v) else None
    if isinstance(v, dict):
        return {k: _finite_only(x) for k, x in v.items()}
    if isinstance(v, (list, tuple)):
        return [_finite_only(x) for x in v]
    return v


def _json_text(v):
    """`v` as JSON text that is JSON: what every record is stored as, and every response sent as.

    json.dumps writes NaN and Infinity as bare words. No browser parses those -- res.json() throws,
    so one such number in one record stopped every device that pulled it -- and Postgres jsonb
    refuses the row, so the pulls that filter on a field failed outright (server-bugs report, C2).
    They are refused on the way in now. One stored before that, or reached another way (a stored
    NaN is carried into the next write by the field merge, and max() keeps a NaN it meets first),
    is written as null instead, so the row heals at its next write and a response is still read."""
    try:
        return json.dumps(v, allow_nan=False)
    except ValueError:
        return json.dumps(_finite_only(v), allow_nan=False)


def _upsert_record(c, store, rid, data, updated, base_rev, heard=None):
    """Insert/update a record with a fresh rev. Returns the new rev. `heard` is the list of the sendings it has taken
    (_hear), when this write is one: any other writer leaves the list as it is.

    The payload carries the timestamp too, because that is the one devices
    compare: pullPage() applies a record only when `data.updatedAt` beats the
    copy it already holds. Server-side writes built their payload by hand and
    mostly forgot it — so a rename, a lastLoginAt or a tombstone bumped the
    envelope, the device judged the record "not newer", and the change was
    invisible on every phone that already had the record. One rename went
    through to the server and stayed hidden on the floor for a day. Stamped
    here rather than at each call site, so the next one cannot forget."""
    rev = base_rev + 1
    if isinstance(data, dict) and not (_number(data.get("updatedAt")) or 0) >= updated:
        data["updatedAt"] = updated
    if heard is None:
        c.execute("""INSERT INTO records(store,id,data,updatedAt,rev) VALUES(?,?,?,?,?)
                     ON CONFLICT(store,id) DO UPDATE SET
                       data=excluded.data, updatedAt=excluded.updatedAt, rev=excluded.rev""",
                  (store, rid, _json_text(data), updated, rev))
    else:
        c.execute("""INSERT INTO records(store,id,data,updatedAt,rev,heard) VALUES(?,?,?,?,?,?)
                     ON CONFLICT(store,id) DO UPDATE SET
                       data=excluded.data, updatedAt=excluded.updatedAt, rev=excluded.rev, heard=excluded.heard""",
                  (store, rid, _json_text(data), updated, rev, json.dumps(heard)))
    return rev


# The key of the one advisory lock every writer of a rev takes on Postgres. Any
# number nothing else in the database locks on; this one is a hash of the name.
_REV_LOCK = 86925391995874562
_WRITER_SILENT_MS = 60000
# The login counters' advisory locks (reserve_attempt) use the two-number form,
# whose keys can never meet a one-number key like _REV_LOCK: the first number
# says which kind of key, the second is a hash of the key itself.
_LOGIN_LOCK_USER, _LOGIN_LOCK_IP = 1735550001, 1735550002


def _base_rev(c):
    """The highest rev handed out so far: the next record written takes base + 1
    (_upsert_record). Call it with _lock held, and commit before leaving it.

    _lock is per process, and production is several containers on one database.
    Two of them read the same MAX(rev), so two rows got one rev, and a device whose
    cursor had already passed that rev never received the second row (server-bugs
    report, D4; LIVE-ISSUES 3). On Postgres every writer therefore first takes an
    advisory lock that is held until its transaction ends, and reads MAX(rev) only
    once it has it, when the last writer's rows are committed. Two statements, not
    one: a statement reads the database as it was when the statement began, which
    for a combined one is before the wait for the lock. SQLite is as it was.

    With the lock comes a limit on how long its transaction may stand with nothing
    asked of it. A container that is stopped in the middle of a write, its
    connection left open, would otherwise hold up every write in every other one
    until somebody found it; Postgres now ends such a transaction after a minute.
    The setting ends with the transaction, and no write here pauses that long."""
    if isinstance(getattr(c, "over", c), _PgConn):
        c.execute("SELECT pg_advisory_xact_lock(%d), set_config('idle_in_transaction_session_timeout', '%d', true)"
                  % (_REV_LOCK, _WRITER_SILENT_MS))
    return c.execute("SELECT COALESCE(MAX(rev),0) FROM records").fetchone()[0]


def seed_users():
    with _lock:
        c = db()
        for uid, name, role, pin in SEED_USERS:
            # A seeded account the owner deleted stays deleted. Without this the
            # next cold start put it straight back, with its published PIN.
            if _user_tombstoned(c, uid):
                continue
            if not c.execute("SELECT 1 FROM users WHERE id=?", (uid,)).fetchone():
                salt = uuid.uuid4().hex
                c.execute("INSERT INTO users(id,name,role,salt,pin_hash) VALUES(?,?,?,?,?)",
                          (uid, name, role, salt, hash_pin(salt, pin)))
                # publish a PIN-FREE user record so devices see the roster but never
                # the credential (PINs live only as salted hashes, server-side).
                rev = _base_rev(c)
                _upsert_record(c, "users", uid,
                               {"id": uid, "name": name, "role": role}, now_ms(), rev)
        c.commit()
        c.close()


_BOOTSTRAPPED = False
_BOOT_ERROR = None
_BOOT_LOCK = threading.Lock()


def bootstrap():
    """Everything that used to live under `if __name__ == "__main__"`.

    Vercel imports Handler and never runs the __main__ block, so on serverless
    none of this happened: no seeded owner account (nobody could log in, so the
    restore could not even authenticate), and ENABLE_DEMO_SEED=0 silently stopped
    purging the demo accounts whose PINs are published in this repo.

    Idempotent and cheap after the first call, so the request path can call it on
    every request and pay only a boolean check once a container is warm.
    """
    global _BOOTSTRAPPED, _BOOT_ERROR
    if _BOOTSTRAPPED:
        return
    with _BOOT_LOCK:
        if _BOOTSTRAPPED:
            return
        try:
            _load_live_gps()
            rebuild_disabled_logins()
            if ENABLE_DEMO_SEED:
                seed_users()
                # A throwaway preview's invented fleet (demo_fleet.py): only with DEMO_FLEET=1, only on a local SQLite
                # file, only into an empty one. Production sets none of this and never reaches the import.
                if os.environ.get("DEMO_FLEET", "") == "1" and not _USE_PG and not _USE_TURSO:
                    import sys as _sys
                    import demo_fleet
                    demo_fleet.seed(_sys.modules[__name__])
            elif PURGE_DEMO_USERS:
                purge_demo_users()
            _BOOTSTRAPPED = True
            _BOOT_ERROR = None
        except Exception as e:
            # Recorded rather than swallowed. This failing means no accounts exist,
            # so every login returns "invalid PIN" with nothing to explain why.
            _BOOT_ERROR = "%s: %s" % (type(e).__name__, _redact(e))
            raise


def purge_demo_users():
    """Remove demo accounts that ENABLE_DEMO_SEED created on an earlier boot.

    Turning the flag off only stops seeding — it does not delete what a previous
    run already inserted. Since the demo PINs are published in a public repo,
    leaving them behind on a real deployment is a live owner-level hole.

    An account is only removed if its stored hash still matches the demo PIN,
    i.e. nobody ever changed it. That is what makes this safe to run on every
    boot: the moment the owner sets a real PIN, their account stops matching and
    is kept.
    """
    with _lock:
        c = db()
        removed = []
        for uid, _name, _role, pin in SEED_USERS:
            row = c.execute("SELECT salt,pin_hash FROM users WHERE id=?", (uid,)).fetchone()
            if not row:
                continue
            if hash_pin(row[0], pin) == row[1]:
                c.execute("DELETE FROM users WHERE id=?", (uid,))
                # A tombstone, not a hard delete: /pull can only tell a device
                # about a record it can still see. Deleting the row outright
                # left the demo tile on every phone that had already synced —
                # visible on the login screen, with a PIN that may still be
                # cached on it.
                rev0 = _base_rev(c)
                _upsert_record(c, "users", uid, {"id": uid, "_deleted": True}, now_ms(), rev0)
                removed.append(uid)
        c.commit()
        c.close()
    if removed:
        print("Removed demo accounts still using their published PINs: " + ", ".join(removed))
    return removed


# ----------------------------- auth helpers --------------------------------
def client_ip(handler):
    """The caller's address, from a source the caller cannot choose.

    The first X-Forwarded-For value is whatever the client wrote, so keying the
    per-IP backstop on it let a script present a fresh IP with every guess, or
    pin the garage's shared IP to lock every staff member out. On Vercel the
    platform sets x-real-ip itself. Elsewhere a proxy is trusted only when
    TRUSTED_PROXY_HOPS says how many sit in front, and then the address is read
    from the right-hand end, which the proxies wrote."""
    if _ON_VERCEL:
        ip = (handler.headers.get("x-real-ip") or "").strip()
        if ip:
            return ip
    hops = TRUSTED_PROXY_HOPS
    if hops > 0:
        parts = [p.strip() for p in (handler.headers.get("X-Forwarded-For") or "").split(",") if p.strip()]
        if len(parts) >= hops:
            return parts[-hops]
    return handler.client_address[0]


class _RollbackOnError:
    """`with _lock:` without the lock: what an exception leaves open on this thread's Postgres connection is
    rolled back before it leaves the block."""

    def __enter__(self):
        return self

    def __exit__(self, kind, value, tb):
        if kind is not None and _PG_CONN is not None:
            _PG_CONN.rollback()
        return False


def _counter_lock():
    """What the login counters' writes (reserve_attempt, release_attempt) are made under.

    On SQLite, _lock, as every write is. On Postgres the counters take advisory locks of their own, per account
    and per address, which every container shares and _lock never could (S5); _lock only added a wait. Since
    D4 a push here holds _lock while it waits for another container's push to commit, so a sign-in beside a
    one-record push of its own container waited out a 1,000-row push in another: 409 to 414 ms, against 9 to
    12 on bc79b27 (review of 18 Dec, R2-3)."""
    return _RollbackOnError() if _USE_PG else _lock


def reserve_attempt(uid, ip, nonce=None):
    """Count this login attempt BEFORE the PIN is checked, and refuse it if the
    account or address is already at its limit. Returns seconds to wait, or 0.

    Checking the count and recording a failure as two separate steps let a burst
    of simultaneous requests all pass the check before any failure was written,
    so far more than MAX_FAILS guesses were tried per window. The check and the
    insert are now one step, and a correct PIN removes its own reservation."""
    now = int(time.time())
    cutoff = now - LOCK_WINDOW
    ukey, ikey = "u:" + uid, "ip:" + ip
    with _counter_lock():
        c = db()
        if isinstance(c, _PgConn):
            # _lock is per process, and several containers take logins: a burst of
            # wrong PINs sent at once passed the count in each of them before any
            # had written its failure, 6 to 9 checked against a limit of 5
            # (server-bugs report, S5). These are held until the commit below.
            # Account first, then address, every time, so two logins never wait
            # on each other the other way round.
            c.execute("SELECT pg_advisory_xact_lock(%d, hashtext(?))" % _LOGIN_LOCK_USER, (ukey,))
            c.execute("SELECT pg_advisory_xact_lock(%d, hashtext(?))" % _LOGIN_LOCK_IP, (ikey,))
        c.execute("DELETE FROM loginfails WHERE at < ?", (cutoff,))
        for key, limit in ((ukey, MAX_FAILS), (ikey, MAX_IP_FAILS)):
            rows = c.execute("SELECT at FROM loginfails WHERE k=? AND at>=? ORDER BY at ASC",
                             (key, cutoff)).fetchall()
            if len(rows) >= limit:
                c.commit()
                c.close()
                return max(int(LOCK_WINDOW - (now - rows[0][0])) + 1, 1)
        for key in (ukey, ikey):
            c.execute("INSERT INTO loginfails(k,at,nonce) VALUES(?,?,?)", (key, now, nonce))
        c.commit()
        c.close()
    return 0


def release_attempt(uid, ip, nonce=None):
    """A correct PIN: drop this account's failure history and the one reservation
    this attempt added to the address. The rest of the address's count stays —
    one good login used to wipe it, so a valid account reset the backstop for
    every guess made against other accounts."""
    with _counter_lock():
        c = db()
        c.execute("DELETE FROM loginfails WHERE k=?", ("u:" + uid,))
        if nonce:
            c.execute("DELETE FROM loginfails WHERE k=? AND nonce=?", ("ip:" + ip, nonce))
        c.commit()
        c.close()


def _user_tombstoned(c, user_id):
    """Was this account deliberately deleted? /auth/users/delete leaves a
    tombstone on the synced roster row; that is the record of the decision."""
    row = c.execute("SELECT data FROM records WHERE store='users' AND id=?", (user_id,)).fetchone()
    if not row:
        return False
    try:
        return bool(json.loads(row[0]).get("_deleted"))
    except Exception:
        return False


# Every crew login used to be created with this one PIN, and the ids it protects
# are listed by the public /roster. It now only exists on accounts made before
# per-person PINs; register_roster replaces it, and login refuses it.
CREW_DEFAULT_PIN = "0000"
CREW_ROLES = ("driver", "conductor")
_SEED_PIN = {uid: pin for uid, _n, _r, pin in SEED_USERS}


# `office` reads how the drivers and conductors are performing and what passengers
# said about them, and keeps the insurance policies (the owner's answer 3, 15 Dec
# 2026); it writes nothing else of the business. It is deliberately
# absent from PII_ROLES below, so the crew records it receives arrive with the
# phone number, address, licence, documents and salary stripped out — an office
# clerk comparing ratings has no business holding a driver's Aadhaar.
ALL_ROLES = ("owner", "supervisor", "crewmanager", "office", "store", "mechanic", "driver", "conductor")
# The accounts a supervisor may create or reset. Mirrors the app's rule that only
# the owner creates supervisors, crew managers and owners (saveStaff in app.js).
SUPERVISOR_MANAGES = ("store", "mechanic", "driver", "conductor")


def may_manage(actor_role, target_role):
    """Can someone with actor_role create, or reset the PIN of, target_role?"""
    if actor_role == "owner":
        return target_role in ALL_ROLES
    if actor_role == "supervisor":
        return target_role in SUPERVISOR_MANAGES
    return False


def user_role(user_id):
    c = db()
    row = c.execute("SELECT role FROM users WHERE id=?", (user_id,)).fetchone()
    c.close()
    return row[0] if row else None


def random_pin():
    """A 4-digit PIN that is not the old shared crew default."""
    while True:
        p = "%04d" % _secrets.randbelow(10000)
        if p != CREW_DEFAULT_PIN:
            return p


def pin_refusal(user_id, role, pin):
    """A PIN anyone can read off the public source is not a credential.

    Returns why this PIN may not be used for this account (at login, or as a new
    PIN), or None. The published demo PINs stay usable only while the demo seed
    is explicitly switched on for local testing."""
    pin = str(pin or "")
    if not ENABLE_DEMO_SEED and _SEED_PIN.get(user_id) == pin:
        return "demo_pin"
    if role in CREW_ROLES and pin == CREW_DEFAULT_PIN:
        return "default_pin"
    return None


def login_refusal(user_id, pin):
    """pin_refusal() for an existing account, looked up by id. None if unknown."""
    c = db()
    row = c.execute("SELECT role FROM users WHERE id=?", (user_id,)).fetchone()
    c.close()
    return pin_refusal(user_id, row[0], pin) if row else None


def _stamp_login_pg(uid, stamp, now):
    """A sign-in's time on Postgres: in the users table at once, and on the login's roster record if the locks a
    rev needs come within LOGIN_STAMP_WAIT_MS (review of 18 Dec, R2-3).

    A rev waits for the lock every container's writes share (_base_rev), held until a push commits, and for
    this process's _lock, which a push here holds while it waits for the other. A sign-in waited out another
    container's 1,000-row push: 349 to 542 ms alone, 409 to 414 beside a one-record push of its own
    container, against 9 to 12 on bc79b27 (the review's measurement; 109 to 115 ms with the bound, measured
    the same way). The users table needs neither lock, so it has the time first,
    committed on its own; past the bound the roster record is left to the next sign-in. SET LOCAL ends with
    its transaction, so no write that later uses this connection inherits the bound, and the bound is never
    0, which to Postgres means no bound at all."""
    c = db()
    c.execute("UPDATE users SET last_login=? WHERE id=?", (now, uid))
    c.commit()
    until = time.monotonic() + LOGIN_STAMP_WAIT_MS / 1000.0
    if not _lock.acquire(timeout=LOGIN_STAMP_WAIT_MS / 1000.0):
        return
    try:
        c.execute("SET LOCAL lock_timeout = %d" % max(1, int((until - time.monotonic()) * 1000)))
        _upsert_record(c, "users", uid, stamp, now, _base_rev(c))
        c.commit()
    finally:
        c.rollback()                 # what an error left open goes before the next writer gets _lock
        _lock.release()


def do_login(user_id, pin):
    c = db()
    row = c.execute("SELECT id,name,role,salt,pin_hash FROM users WHERE id=?", (user_id,)).fetchone()
    c.close()
    if not row or hash_pin(row[3], pin) != row[4]:
        return None
    # Stamp the login, and push it through the synced roster rather than widening
    # the public /roster: when an account was last used is operational data for
    # whoever manages staff, and `users` is only readable with a token.
    now = now_ms()
    stamp = {"id": row[0], "name": row[1], "role": row[2], "lastLoginAt": now}
    try:
        if _USE_PG:
            _stamp_login_pg(row[0], stamp, now)
        else:
            with _lock:
                c2 = db()
                c2.execute("UPDATE users SET last_login=? WHERE id=?", (now, row[0]))
                rev = _base_rev(c2)
                _upsert_record(c2, "users", row[0], stamp, now, rev)
                c2.commit()
                c2.close()
    except Exception:
        pass          # a login must never fail because bookkeeping did
    # `readScope` is the digest of WHAT THIS ROLE MAY READ (contract 2.3). The
    # device stores it and rewinds both cursors when it changes, so a widening
    # re-drains the one role it affects instead of every device in the fleet --
    # which is why SCOPE_V stays put. sha256 in v2_perms, never hash(): that is
    # salted per process and would rewind every device on every cold start.
    # v1's login reads named keys and ignores an extra one, so the ~100 live
    # phones are unaffected. Computed here because this is the one place the
    # login body is built; the field was specified, the digest existed and the
    # client already read it, and nothing put the two together (assembly).
    return {"token": _make_token(row[0], row[3]), "user": {"id": row[0], "name": row[1], "role": row[2]},
            "readScope": v2_perms.read_scope_digest(row[2])}


def user_exists(user_id):
    """Does the server hold a login for this id?

    A rejected login has two very different causes, and the client has to tell
    them apart: the PIN is wrong, or the account lives only on the device (the
    bulk-seeded crew were never registered here). Answering both with a bare 401
    forced the client to fall back to its cached PIN in BOTH cases, which kept a
    rotated PIN working on any phone that had used the old one.
    """
    c = db()
    row = c.execute("SELECT 1 FROM users WHERE id=?", (user_id,)).fetchone()
    c.close()
    return bool(row)


# Tokens issued before sessions were bound to the PIN carry the old signature.
# They are honoured only if they expire before this moment (2026-09-17 18:00 UTC),
# so the change logs nobody out, and after it no unbound token works at all.
LEGACY_TOKEN_CUTOFF = 1789668000


def _token_sig(uid, exp, salt):
    """The signature covers the account's current PIN salt. set_pin gives the
    account a new salt, so a PIN change or reset ends every session issued under
    the old PIN — before, a token taken from a phone kept working for its whole
    lifetime after the PIN it came from was changed."""
    msg = f"{uid}.{exp}.{salt}" if salt is not None else f"{uid}.{exp}"
    return hmac.new(_session_secret().encode(), msg.encode(), hashlib.sha256).hexdigest()


def _secret_eq(given, want):
    """hmac.compare_digest on the UTF-8 bytes of both, so in constant time, and never raising.

    On two str, compare_digest raises for anything outside ASCII, and a header holds whatever its
    sender put there: a session token, the GPS provider's self-check, the redPro collector and the
    AI-job triggers each answered such a header 500 instead of 401 (V2's report, after M1)."""
    return hmac.compare_digest(given.encode("utf-8", "surrogatepass"), want.encode("utf-8", "surrogatepass"))


def _make_token(uid, salt):
    exp = int(time.time() + SESSION_TTL)
    return f"{uid}.{exp}.{_token_sig(uid, exp, salt)}"


# A session that is being USED is renewed before it runs out (audit A2, 22 Nov
# 2026). Every session lasted SESSION_TTL from its sign-in with no renewal at all,
# so it died under whoever had the app open across a working day, and the app then
# showed "No signal" for ever. Now an authenticated /pull whose token has less
# than this left gets a fresh one back, for the same person under the same PIN --
# so a PIN change still ends it (the signature covers the salt), and a device that
# is not used still runs out. Below half the session, capped at two hours: with the
# default 12 h that is the last 2 h, which every device that polls every four
# seconds reaches and renews in. How LONG a session lasts is unchanged: that is
# SESSION_TTL_SEC, the owner's call.
SESSION_RENEW_BELOW = int(os.environ.get("SESSION_RENEW_BELOW_SEC", str(min(2 * 3600, SESSION_TTL // 2))))


def renewed_token(token):
    """A fresh token for `token`'s person when `token` is close to its end, else None.

    Called only for a token user_for_token() has just accepted, so this checks the
    time left and that the account still exists and is not turned off; the new
    token is signed under the account's CURRENT salt, which is the one the old
    token was accepted under."""
    parts = (token or "").split(".")
    if len(parts) != 3:
        return None
    try:
        left = int(parts[1]) - time.time()
    except ValueError:
        return None
    if left <= 0 or left > SESSION_RENEW_BELOW:
        return None
    c = db()
    row = c.execute("SELECT salt FROM users WHERE id=? AND id NOT IN "
                    "(SELECT id FROM disabledlogins)", (parts[0],)).fetchone()
    c.close()
    if not row:
        return None
    return _make_token(parts[0], row[0])


def user_for_token(token):
    # Stateless: verify the HMAC signature + expiry — no in-memory session store,
    # so tokens stay valid across server restarts (no cold-start 401 storm).
    parts = (token or "").split(".")
    if len(parts) != 3:
        return None
    uid, exp, sig = parts
    try:
        if int(exp) < time.time():
            return None
    except ValueError:
        return None
    # A header holds whatever its sender put there, and Postgres refuses a NUL in text: such an id was
    # sent as it came and answered 500, not 401 (review of 18 Dec, F6). No login's id has one.
    if not _text_ok(uid):
        return None
    c = db()
    row = c.execute("SELECT id,name,role,salt FROM users WHERE id=? AND id NOT IN "
                    "(SELECT id FROM disabledlogins)", (uid,)).fetchone()
    c.close()
    if not row:
        return None
    if not _secret_eq(sig, _token_sig(uid, exp, row[3])):
        if int(exp) > LEGACY_TOKEN_CUTOFF or not _secret_eq(sig, _token_sig(uid, exp, None)):
            return None
    return {"id": row[0], "name": row[1], "role": row[2]}


def session_end(token):
    """Why a session that user_for_token() refused signs nobody in: "time", it has only run its hours; "login", that login
    was deleted, turned off or given another PIN; None for what never was a session. What a phone kept of pictures goes
    with the login, and stays for a person who will sign in again (Handler._pictures_out)."""
    parts = (token or "").split(".")
    if len(parts) != 3 or not (parts[1].isascii() and parts[1].isdigit()) or not _text_ok(parts[0]):
        return None
    c = db()
    row = c.execute("SELECT salt FROM users WHERE id=? AND id NOT IN "
                    "(SELECT id FROM disabledlogins)", (parts[0],)).fetchone()
    c.close()
    return "time" if row and _secret_eq(parts[2], _token_sig(parts[0], parts[1], row[0])) else "login"


def login_id_for(actor_id, key, name, role):
    """The id of the login a request with a key is for: the same request always names the same login.

    The new-login sheet sends a random key with its form and sends it again while the form is about the same login,
    so a request made twice because its answer was lost finds the login the first one made (create_user). Who asks,
    the name and the role count too: the same key from somebody else, or for another login, is another request.
    It is worked out under the server's own secret, as its tokens are, so nobody can choose a key that lands on
    somebody else's login; and it is sixteen hex digits where create_user draws six, because two alike are refused
    by the table when they are drawn, and here would be taken for one login."""
    msg = json.dumps(["new login", actor_id, key, name, role])
    return "u-" + hmac.new(_session_secret().encode(), msg.encode(), hashlib.sha256).hexdigest()[:16]


def create_user(name, role, pin, uid=None, actor=None):
    """Make a login and its roster record. With `uid` (login_id_for) the login may be there already, made by the
    same request before its answer was lost: then it is answered as it stands, with the PIN typed last, and nothing
    is written when that is the PIN it has (a new salt would sign its owner out). None when it has been deleted
    since: a request sent again never brings back a login somebody took away."""
    salt = uuid.uuid4().hex
    with _lock:
        c = db()
        # First, so that the same request at two containers is one after the other: the second looks once the first
        # has committed (_base_rev), and does not try to make the same login.
        rev = _base_rev(c)
        if uid:
            row = c.execute("SELECT name,role,salt,pin_hash FROM users WHERE id=?", (uid,)).fetchone()
            if row and hash_pin(row[2], pin) != row[3]:
                c.execute("UPDATE users SET salt=?, pin_hash=? WHERE id=?", (salt, hash_pin(salt, pin), uid))
                _log_login(c, actor, uid, "edit", row[0], pin=True)
                c.commit()
            if row or _user_tombstoned(c, uid):
                c.close()
                return {"id": uid, "name": row[0], "role": row[1]} if row else None
        uid = uid or "u-" + uuid.uuid4().hex[:6]
        c.execute("INSERT INTO users(id,name,role,salt,pin_hash) VALUES(?,?,?,?,?)",
                  (uid, name, role, salt, hash_pin(salt, pin)))
        _upsert_record(c, "users", uid, {"id": uid, "name": name, "role": role}, now_ms(), rev)
        _log_login(c, actor, uid, "add", name, {"name": [None, name], "role": [None, role]})
        c.commit()
        c.close()
    return {"id": uid, "name": name, "role": role}


def rename_user(user_id, name, actor=None):
    """Correct the name on an account itself, not just on the synced record.

    Two places carry a person's name: the `users` table, which is what the
    server hands out at /roster and stamps nowhere else, and the synced `users`
    record, which is what every device actually displays. Renaming only the
    record leaves a device that has never synced showing the old name from the
    roster fallback, so both move together or neither does."""
    with _lock:
        c = db()
        row = c.execute("SELECT id,name,role FROM users WHERE id=?", (user_id,)).fetchone()
        if not row:
            c.close()
            return None
        c.execute("UPDATE users SET name=? WHERE id=?", (name, user_id))
        # Merge into whatever the record already holds rather than replacing it:
        # a user record can carry more than the three roster columns, and a
        # rename has no business dropping the rest of it.
        old = c.execute("SELECT data FROM records WHERE store='users' AND id=?", (user_id,)).fetchone()
        data = {}
        if old:
            try:
                data = json.loads(old[0]) or {}
            except Exception:
                data = {}
        data.update({"id": user_id, "name": name, "role": row[2]})
        data.pop("_deleted", None)
        rev = _base_rev(c)
        _upsert_record(c, "users", user_id, data, now_ms(), rev)
        if row[1] != name:
            _log_login(c, actor, user_id, "edit", name, {"name": [row[1], name]})
        c.commit()
        c.close()
    return {"id": row[0], "was": row[1], "name": name, "role": row[2]}


def set_pin(user_id, pin, actor=None):
    """Rotate a user's PIN (new salt + hash). Returns False if no such user."""
    with _lock:
        c = db()
        row = c.execute("SELECT name FROM users WHERE id=?", (user_id,)).fetchone()
        if not row:
            c.close()
            return False
        salt = uuid.uuid4().hex
        c.execute("UPDATE users SET salt=?, pin_hash=? WHERE id=?", (salt, hash_pin(salt, pin), user_id))
        _log_login(c, actor, user_id, "edit", row[0], pin=True)
        c.commit()
        c.close()
    return True


def pin_is(user_id, pin):
    """Whether this is the PIN the login has now."""
    c = db()
    row = c.execute("SELECT salt,pin_hash FROM users WHERE id=?", (user_id,)).fetchone()
    c.close()
    return bool(row) and _secret_eq(hash_pin(row[0], pin), row[1])


def change_own_pin(user_id, old, new, actor=None):
    """A person's own PIN, from the one they use now to a new one. The new salt, or None: `old` is not their PIN.

    It writes only where the salt is still the one `old` was checked against. _lock is per process, so of two changes
    at once in two containers both could find the old PIN right, and the later one would have replaced a PIN its
    person had just been told was set. On Postgres the second update waits for the first and then finds no row; what
    is stored afterwards says whose it was."""
    with _lock:
        c = db()
        row = c.execute("SELECT name,salt,pin_hash FROM users WHERE id=?", (user_id,)).fetchone()
        if not row or not _secret_eq(hash_pin(row[1], old), row[2]):
            c.close()
            return None
        salt = uuid.uuid4().hex
        c.execute("UPDATE users SET salt=?, pin_hash=? WHERE id=? AND salt=?", (salt, hash_pin(salt, new), user_id, row[1]))
        now = c.execute("SELECT salt FROM users WHERE id=?", (user_id,)).fetchone()
        if not now or now[0] != salt:
            c.close()
            return None
        _log_login(c, actor, user_id, "edit", row[0], pin=True)
        c.commit()
        c.close()
    return salt


# ----------------------------- sync helpers --------------------------------
# Server-side write enforcement (mirrors the client PERMS matrix in app.js so no
# legitimate flow is denied). Allow-list: a role may push to a store only if listed.
# owner passes everything. An unknown store, or a role not listed, → denied (the
# record is rejected, the client quarantines it — it never wedges the outbox).
# This is the teeth behind the anti-pilferage gate: a driver/conductor/mechanic
# token can no longer forge a ledger/vendor/fleet row via a crafted request.
# Whoever may send a unit out may paper it -- the owner's decision 3. The piece and
# its gate pass share ONE literal below, so the two keys are the same object and
# cannot drift; v2_perms.assert_write_roles_follow checks it again at import, and
# /health reports it (permsOk) for anyone who cannot read a traceback.
_PIECE_WRITERS = {"owner", "supervisor", "store", "crewmanager"}
_INCIDENT_WRITERS = {"owner", "supervisor"}
# Who keeps the insurance policies. v2_perms.assert_insurance_roles holds this to
# v2_perms.INSURANCE_ROLES and to the store's readers, at import and on /health.
_INSURANCE_WRITERS = {"owner", "supervisor", "office"}
WRITE_ROLES = {
    "ledger":        {"owner", "supervisor", "store"},
    "purchases":     {"owner", "supervisor", "store"},
    "vendors":       {"owner", "supervisor", "store"},
    # The crew manager also books diesel, AdBlue and tyres: the person who runs
    # the duty board is the one at the pump and at the tyre shop. They stay out
    # of the stock ledger, bills and job cards — and `fuel`/`def` are
    # append-only for everyone but a manager (below), so an entry that shows a
    # mileage drop cannot be edited away by whoever made it.
    "components":    _PIECE_WRITERS,
    "def":           {"owner", "supervisor", "store", "crewmanager"},
    "fuel":          {"owner", "supervisor", "store", "crewmanager"},
    "parts":         {"owner", "supervisor", "store"},
    "audits":        {"owner", "supervisor", "store"},
    "buses":         {"owner", "supervisor"},
    # The garage's own settings — labour rate, late cutoff and penalty, the
    # geofence. They decide what a job costs, so they are the owner's and the
    # supervisor's, and they are the same on every phone or the money is not.
    "meta":          {"owner", "supervisor"},
    "routes":        {"owner", "supervisor"},
    # crewmanager is a single-job login: the duty board and the crew bank. It
    # writes `drivers` (bus assignment, details, documents) and nothing else.
    "drivers":       {"owner", "supervisor", "crewmanager"},
    "incidents":     _INCIDENT_WRITERS,
    # An insurance claim is prepared by whoever may log the accident -- the same
    # set object, so the two cannot drift -- and v2_perms.assert_claim_roles checks
    # it again at import. Its `sent*` fields are the server's alone (claimSend);
    # see _guard_claim (insurance-claim-mail-contract.md §6.2).
    "claims":        _INCIDENT_WRITERS,
    # What has happened on a claim since the insurer was told: written by whoever
    # may write the claim, the same set object again (insurance-tracker-contract.md
    # §3), and append-only -- see insurance_rules.guard_claimnote.
    "claimnotes":    _INCIDENT_WRITERS,
    # A policy term per bus and the two per-bus marks (insurance-tracker-contract.md
    # §3, §6.1). What a record may say is insurance_rules.guard_policy's.
    "policies":      _INSURANCE_WRITERS,
    # A breakdown is written at the roadside by whoever is dealing with it, which
    # in practice is the supervisor or the owner. The driver reports the symptom
    # through driverreports; this is the record of the failure itself.
    "breakdowns":    {"owner", "supervisor"},
    # The gate pass is the garage's word that a unit left the premises, and the
    # piece it papers is written by exactly these roles, so the slip follows the
    # unit. What the slip may SAY is not left to the role list: v2_outside holds
    # the one-way out -> returned machine, the frozen identifiers and the
    # server-derived serial check.
    "gatepasses":    _PIECE_WRITERS,
    "users":         {"owner", "supervisor"},
    "jobcards":      {"owner", "supervisor", "store", "mechanic"},
    # Who sat on which bus, from when — written by whoever runs the duty board.
    # Append-only; see _guard_write.
    "dutylog":       {"owner", "supervisor", "crewmanager"},
    # The departure checklist. The driver fills it and releases; owner and
    # supervisor only decide go/hold on a failed one. See _guard_write.
    "gatechecks":    {"owner", "supervisor", "driver"},
    # "This name redBus shows on this bus is this crew member", confirmed once by the office.
    "rbalias":       {"owner", "supervisor", "crewmanager"},
    # The conversation log: "we spoke to this man about this, on this day".
    # The office writes these — it is the whole reason that login can write at
    # all — alongside the managers who also have the conversations.
    "crewnotes":     {"owner", "supervisor", "crewmanager", "office"},
    "trips":         {"owner", "supervisor", "driver"},
    "triplog":       {"owner", "supervisor", "driver"},
    # Operational stores every role legitimately writes:
    # The office login writes its own attendance, the usage counters every login
    # writes, what was said to a crew member (crewnotes) and the insurance
    # policies, with the part of the bus and of the garage row a policy needs
    # (v2_perms.may_write_insurance_part). No crew record, no rating, no bus.
    "attendance":    {"owner", "supervisor", "crewmanager", "office", "store", "mechanic", "driver", "conductor"},
    # Every role records its own daily usage counters; the report is read-only
    # aggregation over them, and nothing here carries business data.
    "usage":         {"owner", "supervisor", "crewmanager", "office", "store", "mechanic", "driver", "conductor"},
    "driverreports": {"owner", "supervisor", "store", "mechanic", "driver", "conductor"},
    # Tonight's running list — the duty board's three roles, and nobody else:
    # saying a bus runs tonight is what the gate round and the seat count are
    # both read against. New store, so no v1 device can read, write or clobber
    # it (`sync.js:1040` discards a pulled record whose store it does not know,
    # and `markDirty` returns early for one that is not in its STORES).
    "nightlist":     {"owner", "supervisor", "crewmanager"},
    # Server-ingest only — no client ever pushes these (AirFi → ingest_gps):
    "gpsevents":     set(),
    "gpslive":       set(),
    # Written by the /challans proxy from the upstream response. A client must
    # never be able to push these: forged "no pending challans" rows would hide a
    # real liability, and the data is billable to fetch.
    "challans":      set(),
    # The crew hazri's marks (crew-hazri-contract.md §1). A phone writes `hz-` entries only; the stored night and
    # the closed month are the server's (hazri_rules.guard_entry).
    "hazri": set(v2_perms.HAZRI_ROLES),
}

# Loud at import, in CI and in a test. /health re-asks it per request (perms_ok).
v2_perms.assert_write_roles_follow(WRITE_ROLES)
v2_perms.assert_claim_roles(WRITE_ROLES)
v2_perms.assert_insurance_roles(WRITE_ROLES)
v2_perms.assert_hazri_roles(WRITE_ROLES)


def perms_ok():
    """The derived equalities, as a boolean for /health (contract 2.5): the write
    roles of the slip and the piece agree, and so do their read roles; the claim's
    and its follow-ups' sets are one; so are the policies' (insurance-tracker-
    contract.md §3)."""
    try:
        v2_perms.assert_write_roles_follow(WRITE_ROLES)
        v2_perms.assert_claim_roles(WRITE_ROLES)
        v2_perms.assert_insurance_roles(WRITE_ROLES)
        v2_perms.assert_hazri_roles(WRITE_ROLES)
    except Exception:
        return False
    # The TABLE, not read_roles(): `components` also carries the mechanic's v1
    # compat row (v2_perms.V1_COMPAT_READ), which the slip deliberately does not.
    paper, unit = v2_perms.PAPER_FOLLOWS_UNIT
    return v2_perms.STORE_READ_ROLES[paper] == v2_perms.STORE_READ_ROLES[unit]


# Stores the server alone writes, from an upstream it controls. Enforced ahead of
# every role check, owner included — see may_write().
# `stockmoves` is server-written too: it is the tamper-evident record of every
# change to a part's quantity, so the people it watches must not be able to add
# to it or delete from it.
SERVER_INGEST_ONLY = {"gpsevents", "gpslive", "challans", "odometerlogs", "waconv",
                      # ITS PNR lookups, written only by /its/lookup.
                      "itslookup",
                      "stockmoves",
                      # redPro data, written only by /redpro/ingest from the office collector.
                      "rbservices", "rbreviews", "rbcomplaints", "rbassign",
                      # Claude's reading of each review (whose fault), written only by /ai/reviews;
                      # aimeta is that job's own bookkeeping and is never sent to any phone.
                      "rbreviewai", "aimeta",
                      # Claude's answer for each typed redBus name (name_ai.py), written only by /ai/names.
                      "rbaliasai",
                      # Claude's look at each gate check's photos (gate_ai.py), written only by /ai/gate.
                      "gateai",
                      # Claude's look at each returned old part's photo (core_ai.py), written only by /ai/core.
                      "coreai",
                      # Claude's draft job card for each driver report (report_ai.py), written only by /ai/reports.
                      "reportai",
                      # The weekly coaching notes (coach_ai.py): drafted by /ai/coaching, approved through
                      # /ai/coaching/decide, read by the crew member through /my/coaching.
                      "coachai",
                      # The Monday summary (digest_ai.py), written only by /ai/digest.
                      "digest"}

# A phone with a wrong clock is normal; a record dated 2100 is not. Without a
# bound, last-write-wins makes a far-future write permanent — the owner's
# correction is silently discarded because its timestamp is "older".
MAX_FUTURE_SKEW_MS = 5 * 60 * 1000
# `nightlist`'s id carries the night it is about, and the `date` field has to
# agree with it or one night's ticks land under another night's key.
_NIGHT_DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
# The record is one per NIGHT rather than one per bus per night, which is the
# only reason its cost on a v1 phone is a rounding error. A bound on the map
# keeps it that way.
NIGHTLIST_MAX_BUSES = 200
# A check-in reaching the server later than this after its stated time is marked
# `atUnverified`: offline, or a phone clock set back to dodge a late mark.
ATTENDANCE_TRUST_MS = 10 * 60 * 1000

# Proof that the work happened. Mirrors photoGateReady() in app.js -- but that one
# runs in the browser, which a thief simply does not use. The rule itself is
# v2_outside.has_proof (contract 7); this is the part that needs the connection.
#
# An outside card closes on the vendor's bill, or a reason typed in, or a returned
# gate pass that carries the bill (one event, one amount, one photo -- the bill is
# not photographed twice). The cheap tests run first and the pass lookup runs only
# when they fail, so an ordinary close pays for no query at all.
def _passes_of_card(c, card_id, pointer=None):
    """Gate passes whose `jobId` is this card. `pointer` (the card's gatePassId) is
    a point read tried first; a full scan of the store is the last resort. Only a
    pass of THIS card counts, or a card could borrow another's bill."""
    if c is None or not card_id:
        return []
    out = []
    if pointer:
        row = c.execute("SELECT data FROM records WHERE store='gatepasses' AND id=?",
                        (pointer,)).fetchone()
        try:
            p = json.loads(row[0]) if row else None
        except Exception:
            p = None
        if isinstance(p, dict) and p.get("jobId") == card_id and not p.get("_deleted"):
            out.append(p)
    return out


def _all_passes_of_card(c, card_id):
    """The authoritative list (UI 3.1): every gate pass with `jobId == card.id`.
    LIKE is only a pre-filter so the JSON of unrelated passes is never parsed; the
    exact test is the parsed field."""
    if c is None or not card_id:
        return []
    out = []
    for raw, in c.execute("SELECT data FROM records WHERE store='gatepasses' AND data LIKE ?",
                          ("%" + str(card_id) + "%",)).fetchall():
        try:
            p = json.loads(raw)
        except Exception:
            continue
        if isinstance(p, dict) and p.get("jobId") == card_id and not p.get("_deleted"):
            out.append(p)
    return out


def _close_gate_met(c, card_id, d):
    if v2_outside.has_proof(d, []):
        return True
    if not v2_outside.is_outside(d):
        return False
    pointed = _passes_of_card(c, card_id, d.get("gatePassId"))
    if v2_outside.has_proof(d, pointed):
        return True
    return v2_outside.has_proof(d, _all_passes_of_card(c, card_id))


def _job_crew(rec):
    """User ids on a job card: `assignees` if present, else the one `assignedTo`.

    Mirrors jobCrew() in app.js. Cards written before multi-mechanic jobs have
    only `assignedTo`, and must still have a crew of one.

    Delegates to `v2_perms.job_crew_ids` so the WRITE guard below ("you are not
    on this job") and the READ rule that decides which cards a mechanic receives
    are one sentence. Two copies that drift mean a mechanic who can write a card
    they can no longer see."""
    return v2_perms.job_crew_ids(rec)


# Roles that run the garage. Per-record authorship rules below bind everyone else.
MANAGER_ROLES = ("owner", "supervisor")
# Records that are evidence against the people who write them: counts that show a
# shortfall, fuel that shows a mileage drop. Once written, only a manager changes
# or removes them — the ledger's append-only rule, extended to its siblings.
APPEND_ONLY_FOR_STAFF = ("audits", "fuel", "def")
# Who besides a manager may correct or remove a fill (caps.js editFuelFill). The owner
# gave the crew manager this on 7 Dec; audits stay manager-only.
FILL_EDITORS = {"fuel": ("crewmanager",), "def": ("crewmanager",)}
# What somebody is told who corrected a fill that was removed meanwhile (next/screens/profile.js WHY has its words).
FILL_GONE = "this fill was removed, so the change to it was not saved"
# And who changed a part that was deleted meanwhile. No app deletes one: that is done by hand, for a part entered twice.
PART_GONE = "this part was deleted, so the change to it was not saved"
# What marking a supplier's bill as paid changes, and nothing else does.
PURCHASE_STAFF_FIELDS = ("paymentStatus", "paidAt", "paidBy")
# Who marks a supplier's bill as paid, and who puts a bus's own reading right that was typed too high (owner, 22 Dec).
# v2/caps.js `markPaid` and `correctOdometer` say the same to the app; test_v2_router.js compares them.
MARK_PAID_ROLES = ("owner", "supervisor")
ODOMETER_ROLES = ("owner",)
# Server stamps and bookkeeping that differ on every write and are not content.
_META = ("updatedAt", "_by", "_byRole", "_org", "_createdBy", "_createdRole")
# What the server keeps on a record for itself and no device reads: a job card's former crew, which only a
# mechanic's pull filter matches (v2_perms.former_crew_ids; server-bugs report, W3). The jobcards guard works
# it out again on every write once a card's crew has changed, so it differed from the body of nearly every
# write, and push() took that for a correction: it stamped the write above the stored row and applied it.
# The store's copy of a card from before a move, pushed after the move, put the old crew back, and the
# remark and priority with it (review of 18 Dec, F1); bc79b27 refused that write as stale. push() leaves
# these out when it asks whether the guards changed a payload, and a retry is judged without them, as the
# device that sent it never had them.
# And a part's last whole write, where the record is stamped above it (_whole_at); when it was last counted, and the
# stamp it was made with (_count_by_lines). And the readings of a bus the owner has said were wrong (_wrong_again), and the
# parts of a shelf count that were not taken from it (_note_untaken).
_SERVER_ONLY = {"jobcards": ("prevAssignees",), "parts": ("wholeAt", "countedAt", "madeAt"), "buses": ("odoWrong",),
                "audits": ("untaken",)}


# Fields the server stamps from the token or its own clock on the FIRST write, so
# a device's retry cannot be carrying them: it never saw them. An "identical"
# replay therefore has to be judged with these set aside as well as the metadata
# — otherwise the retry that closes `04 §3.2`'s gap would still be refused, for
# the absence of a field the server put there itself. Content is never in here:
# `attendance.at` is the check-in time and stays a difference that matters.
_REPLAY_STAMPED = {
    "dutylog":    ("by",),
    "crewnotes":  ("by",),
    "attendance": ("userId", "receivedAt", "atUnverified"),
    # The claim's server stamps and the whole sent record: a device pushing back a
    # claim it pulled, with any of these missing or different, changed nothing a
    # person typed -- and the sent record is never the device's to change anyway.
    # The close and suggestion histories are the server's alone (insurance-tracker-contract.md §6.3).
    "claims":     ("toldOtherWayBy", "claimNoBy", "claimNoAt") + claim_mail.SENT_FIELDS
                  + insurance_rules.CLAIM_REPLAY_EXTRA,
    # A follow-up's retry after a lost response is ONE note, never "cannot be
    # changed" (§5.1); a policy's and a mark's who-and-when likewise.
    "policies":   insurance_rules.REPLAY_STAMPED["policies"],
    "claimnotes": insurance_rules.REPLAY_STAMPED["claimnotes"],
    "jobcards":   _SERVER_ONLY["jobcards"],
    "parts":      _SERVER_ONLY["parts"],
    "buses":      _SERVER_ONLY["buses"],
    "hazri":      hazri_rules.REPLAY_STAMPED,
    # The night a check belongs to and who sat on the bus then (crew-hazri-contract.md §8): a phone never had them.
    "gatechecks": hazri_close.GATE_STAMPS,
}


# And what it fills in on later writes too: who closed a card and who signed it off, and when; who closed a trip; who
# said who a name is, and what was said before. Set aside only for the person whose write is the stored one, from a
# phone that has yet to pull it (_sent_again): somebody else signing the same card off has to be told whose signature
# stands.
_FILLED_IN = {
    "jobcards": ("closedBy", "verifiedBy", "verifiedAt") + _SERVER_ONLY["jobcards"],
    "trips":    ("closedBy",),
    "rbalias":  ("decidedBy", "decidedAt", "history", "auto", "reason", "evidence"),
}


def _same_except(a, b, allowed):
    """Are records a and b equal apart from the `allowed` fields and metadata?"""
    keys = (set(a) | set(b)) - set(allowed) - set(_META)
    return all(a.get(k) == b.get(k) for k in keys)


_LEVEL = ("reorderLevel", "levelAt")


def _level_sent(data, stored, stamp, upd):
    """What a pushed part says of its reorder level (contract 4.4, `parts`): "alone", "late", "older" or None.

    A part is sent whole, its count with it, as that phone last read it, and is judged whole by its stamp, because
    nothing decides between two counts. So a level set on a phone that had not heard of the morning's issues put the
    shelf back to the count of before them, and `stockmoves` wrote the difference down as stock nobody could account
    for, against whoever had set the level. `levelAt` is when the level was set. v2/db.js gives it the stamp of the
    save itself when that save changed the level and nothing else that still waits to be sent: "alone", or "late" where
    the stored level was set after it, and then nothing of it is taken. On any other save it is behind the stamp, and
    where the stored level was set after it, the stored one stands: "older".

    `stamp` is the record's as it was sent and `upd` as push() takes it: a stamp too far ahead is brought down there,
    and the level's with it."""
    if not isinstance(data, dict):
        return None
    at = data.get("levelAt")
    if not _whole(at):
        data.pop("levelAt", None)               # none, or no time at all: then nothing is said about the level
        at = 0
    alone = at > 0 and at == stamp
    if at > upd:
        at = data["levelAt"] = upd
    if not isinstance(stored, dict) or stored.get("_deleted") or data.get("_deleted"):
        return None
    had = stored["levelAt"] if _whole(stored.get("levelAt")) else 0
    if alone:
        return "alone" if at >= had else "late"             # late: its stamp is behind the record's too, `stale`
    return "older" if at < had else None


def _whole_at(stored, stamp):
    """The stamp a write of a whole part has to be later than: that of the last one taken (contract 4.4, `parts`).

    It is the record's own, `stamp`, but where that was lifted. A level set alone goes out above the record and says
    nothing of the count, and what somebody had issued or received before it with no signal was then refused as older
    than the level: the stock line said four had gone, the shelf still had them, and whoever had handed them over was
    told to save again, which would have issued them twice (review of 22 Dec, F1). So `wholeAt` keeps the stamp the
    last whole write came with wherever the record stands above it, and the next is judged by that, as if no level
    had been set. A whole write that leaves all but the level as it stands says nothing of the count either."""
    at = stored.get("wholeAt") if isinstance(stored, dict) else None
    return at if _whole(at) else stamp or 0


def _whole(v):
    return isinstance(v, int) and not isinstance(v, bool) and v > 0


def _as_compared(store, data):
    """`data` as push() compares it before and after the guards: without what only the server reads."""
    skip = _SERVER_ONLY.get(store)
    if skip:
        data = {k: v for k, v in data.items() if k not in skip}
    return json.dumps(data, sort_keys=True)


def _crew_by_id(c, crew_id):
    """The live crew-bank record with this id.

    `_crew_record_for` below finds a crew member by their LOGIN; this finds one
    by their crew-bank id. A supervisor-run gate round needs the second: it
    names the driver taking the bus out, who is not the person signed in.
    """
    if c is None or not crew_id or not isinstance(crew_id, str):
        return None
    row = c.execute("SELECT data FROM records WHERE store='drivers' AND id=?",
                    (crew_id,)).fetchone()
    if not row:
        return None
    try:
        d = json.loads(row[0])
    except Exception:
        return None
    return d if isinstance(d, dict) and not d.get("_deleted") else None


_DAY_KEY = re.compile(r"([0-9]{4})-([0-9]{2})-([0-9]{2})")


def _triplog_floor(day):
    """The earliest stamp a stored arrival for `day` can carry, or None when `day` is not a date.

    A phone writes an arrival's day and its stamp from one clock in one moment, so an arrival was
    stamped no earlier than the local midnight that began its day: 5.5 hours before UTC midnight in
    India, 14 anywhere, and two days leaves room. A later write only ever raises a stamp. A phone
    whose clock runs ahead has its stamp clamped to the server's now on the way in, which can be
    days before the day it wrote, so the floor is never later than two days before now either. What
    this cannot find is a phone more than a day and a half ahead logging the same stop of the same
    wrong day twice, two or more days apart."""
    m = _DAY_KEY.fullmatch(day) if isinstance(day, str) else None
    if not m:
        return None
    try:
        midnight = (datetime(int(m.group(1)), int(m.group(2)), int(m.group(3))) - datetime(1970, 1, 1)).days * 86400000
    except ValueError:
        return None
    return min(midnight, now_ms()) - 2 * 86400000


def _guard_crew_login(data, actor, old, c):
    """Which login a crew record names (server-bugs report, S1).

    A crew record marked left or archived switches off the login its `userId` names, so naming a login is
    power over it. Nothing checked the name: a crew manager's one record, naming the owner and marked left,
    locked the owner out, and every cold start did it again. Linking is an owner's or a supervisor's act
    (both clients make logins only from their screens), and only ever to a driver's or a conductor's login."""
    if "userId" not in data:
        return None                  # the merge keeps the stored link
    want, had = data.get("userId") or None, old.get("userId") or None
    if want == had:
        return None
    if actor["role"] not in MANAGER_ROLES:
        # A copy loaded before the record was linked, sent back whole with no link, never gets here: push()
        # puts the stored link back before the guards run.
        return "only an owner or a supervisor may link a crew record to a login"
    if want is None:
        return None
    if not _text_ok(want):
        return "a crew record's login must be a login id"
    role = None
    if c is not None:
        row = c.execute("SELECT role FROM users WHERE id=?", (want,)).fetchone()
        if row:
            role = row[0]
        else:
            # Not made yet: Next's logins sheet and the old app send the roster row and the link first,
            # and /auth/register-roster then makes the login, only ever for a driver or a conductor.
            raw = c.execute("SELECT data FROM records WHERE store='users' AND id=?", (want,)).fetchone()
            try:
                roster = json.loads(raw[0]) if raw else None
            except Exception:
                roster = None
            if isinstance(roster, dict) and not roster.get("_deleted"):
                role = roster.get("role")
    if role is not None and role not in CREW_ROLES:
        return "a crew record can only be linked to a driver's or a conductor's login"
    return None


def _guard_users(rid, data, actor, old, c):
    """The roster record keeps the rules of the endpoints that change a login (server-bugs report, S2).

    Every device takes its sign-in tiles and the names it shows from this record. /auth/users/rename
    refuses a supervisor renaming the owner and /auth/users/delete is the owner's alone, but /push let a
    supervisor do both here. The store stays open to /push, because the old app pushes the record after
    each of those endpoints and both apps push a new crew login's record before /auth/register-roster
    makes the login. So the endpoints' own rules are kept here, and nothing else."""
    login = c.execute("SELECT role FROM users WHERE id=?", (rid,)).fetchone() if c is not None else None
    if data.get("_deleted"):
        if actor["role"] != "owner":
            return "only the owner can delete a login"
        if rid == actor["id"]:
            return "you cannot delete the account you are signed in with"
        if login and login[0] == "owner" and c.execute(
                "SELECT COUNT(*) FROM users WHERE role='owner'").fetchone()[0] <= 1:
            return "that is the last owner \u2014 the garage would be locked out"
        return None
    if login:
        # No endpoint changes a login's role, and a rename writes the record's role from the login. push()
        # puts the login's role on the record before the guards run, so the record here already says it.
        if login[0] == "owner" and actor["role"] != "owner" and "name" in data and data["name"] != old.get("name"):
            return "only the owner can rename an owner account"
        return None
    # No login yet: the record is the first step of making one, judged as /auth/users judges it.
    role = data.get("role", old.get("role"))
    if role not in ALL_ROLES:
        return "unknown role"
    if not may_manage(actor["role"], role):
        return "only the owner can create that role"
    return None


def _crew_record_for(c, user_id):
    """The live crew-bank record (drivers store) whose login is this user.

    A rehire gets a new record and the old one stays, marked left. This returned whichever came
    first, so a rehired driver could be judged as the bus they used to drive: their stops at the
    bus they drive now refused, their own trip refused, their pull narrowed to the old bus
    (server-bugs report, M2). A record that is not left or archived wins; one that is, is the
    answer only when there is no other."""
    if c is None:
        return None
    departed = None
    # The comparison below is the rule. The SQL only leaves out the records this login's id does not stand in: all of them
    # with their photos, 6 MB, came for every report, trip or arrival a driver's phone sent.
    for raw, in c.execute("SELECT data FROM records WHERE store='drivers' AND %s(data, ?)>0" % _find(c),
                          (json.dumps(user_id),)).fetchall():
        try:
            d = json.loads(raw)
        except Exception:
            continue
        if isinstance(d, dict) and d.get("userId") == user_id and not d.get("_deleted"):
            if d.get("status") not in ("left", "archived"):
                return d
            departed = departed or d
    return departed


# A crew member's own redBus reviews. Their phone is never sent the reviews or what links one to
# a trip (redact_for), so the server traces them (crew_trace.py, the same rules as trace.js) and
# returns only the reviews of trips this login's crew record was on: no PNR, seat or time.
CREW_REVIEW_DAYS = 90
_CREW_RV_STORES = ("rbreviews", "rbservices", "gatechecks", "rbassign", "buses", "dutylog", "itslookup", "rbalias", "rbreviewai")
_CREW_RV_MEMO = {"key": None, "ix": None}


def _crew_review_index(c):
    """crewId -> their traced reviews (crew_trace.index_by_crew), and the trace context; rebuilt only
    when one of the stores changed or the day turned. Call with `_lock` held."""
    import crew_trace
    inlist = ",".join("'%s'" % st for st in _CREW_RV_STORES)
    # Re-traced only when one of the stores changed (or the day turned, for the window).
    key = (tuple(c.execute("SELECT COUNT(*), COALESCE(MAX(rev),0) FROM records WHERE store IN (%s)" % inlist).fetchone()),
           int(now_ms() // 86400000))
    if _CREW_RV_MEMO["key"] != key:
        rows = {st: [] for st in _CREW_RV_STORES}
        # Of the reviews, and of what Claude read in them, those of the days shown: they are most of what comes, and all of
        # them came again after any save of a bus, a duty or a gate check. A review is written after its journey.
        for st, raw in c.execute("SELECT store, data FROM records WHERE store IN (%s) AND (store NOT IN ('rbreviews','rbreviewai')"
                                 " OR updatedAt>=?)" % inlist, (now_ms() - (CREW_REVIEW_DAYS + 1) * 86400000,)).fetchall():
            try:
                d = json.loads(raw)
            except Exception:
                continue
            if isinstance(d, dict) and not d.get("_deleted"):
                rows[st].append(d)
        ctx = crew_trace.Context(rows["rbservices"], rows["gatechecks"], rows["rbassign"], rows["buses"],
                                 rows["dutylog"], rows["itslookup"], rows["rbalias"])
        _CREW_RV_MEMO.update(key=key, ctx=ctx, ix=crew_trace.index_by_crew(
            rows["rbreviews"], ctx, now_ms() - CREW_REVIEW_DAYS * 86400000,
            {a.get("id"): a for a in rows["rbreviewai"]}))
    return _CREW_RV_MEMO["ix"] or {}, _CREW_RV_MEMO.get("ctx")


# ---- Round 6b: one trace of every review, the same for every login that reads crew performance ----------
#
# The office, the crew manager, the supervisor and the owner each read crew performance (`crewPerf`), but the stores
# that trace a review to its crew do not reach all four (the ITS matches reach the owner and the supervisor only), so
# each screen working it out would give each login its own answer for one person. The server traces once
# (crew_trace.resolve, the rules of trace.js) and answers all four alike: for every review, the bus and the crew and
# how they were found, with what was said and never who said it; per crew member, the figures the screens show.
# Not kept by any cache (it is answered under /v2/data/), and kept by no device: the screens hold it in memory.
CREW_PERF_ROLES = v2_perms.REVIEWERS          # owner, supervisor, crew manager, office: `crewPerf` in v2/caps.js
RV_MIN_SAMPLE = 10                             # app.js RV_MIN_SAMPLE: reviews that count before a figure is fair
RV_TALK_BELOW = 60                             # app.js viewOfficeHome: a talk is needed below 60
_RV_ALL_MEMO = {"key": None, "rows": None}


def _rv_counts_for(faults, role):
    """app.js rvCountsFor: a review counts against a driver (or a conductor) unless Claude's reading of it puts the
    fault somewhere else."""
    if not faults:
        return True
    mine = ("conductor", "crew") if role == "conductor" else ("driver", "crew")
    return any(f in mine for f in faults)


def _review_traces(c):
    """Every live review with its trace and Claude's reading, newest journey first: [(at, review, trace, ai)].
    Rebuilt only when one of the trace's stores changed or the day turned, as _crew_review_index. Call with `_lock`
    held."""
    import crew_trace
    inlist = ",".join("'%s'" % st for st in _CREW_RV_STORES)
    key = (tuple(c.execute("SELECT COUNT(*), COALESCE(MAX(rev),0) FROM records WHERE store IN (%s)" % inlist).fetchone()),
           int(now_ms() // 86400000))
    if _RV_ALL_MEMO["key"] != key:
        rows = {st: [] for st in _CREW_RV_STORES}
        for st, raw in c.execute("SELECT store, data FROM records WHERE store IN (%s)" % inlist).fetchall():
            try:
                d = json.loads(raw)
            except Exception:
                continue
            if isinstance(d, dict) and not d.get("_deleted"):
                rows[st].append(d)
        ctx = crew_trace.Context(rows["rbservices"], rows["gatechecks"], rows["rbassign"], rows["buses"],
                                 rows["dutylog"], rows["itslookup"], rows["rbalias"])
        ai = {a.get("id"): a for a in rows["rbreviewai"]}
        out = []
        for rv in rows["rbreviews"]:
            at = crew_trace.parse_local(rv.get("boardAt"))
            tr = crew_trace.resolve({"pnr": rv.get("pnr"), "routeId": rv.get("routeId"), "boardAt": at}, ctx)
            out.append((at, rv, tr, ai.get("ai-" + str(rv.get("id")))))
        out.sort(key=lambda x: (-(x[0] or 0), str(x[1].get("id") or "")))
        _RV_ALL_MEMO.update(key=key, rows=out)
    return _RV_ALL_MEMO["rows"] or []


def _js_round(x):
    """Math.round, half up, as the old app rounds its figures (Python's round() goes to the even number)."""
    return int(math.floor(x + 0.5))


def crew_perf_answer(actor):
    """(status, body) for GET /crew/reviews. Shape and rules: docs/v2/plan/round6b-office-reviews-ui.md.

    A review's copy is crew_trace.crew_copy: what was said and about which trip, never who said it (no PNR, ticket,
    seat, fare or amount, a long number in the words masked), with the day of its journey, for all four logins alike.
    The office is sent the day as the other three are (round 6b, returned): its own copy of every review carries the
    journey's date and time (`boardAt`, `doj`), as the live server sends them, and the old app's office home and
    Reviews are worked out from them. Whether the office should be sent the journey's date at all is the owner's
    question (DECISIONS.md section 18), not this answer's. A review whose sources disagree on the bus names nobody, as
    in index_by_crew."""
    import crew_trace
    role = (actor or {}).get("role")
    if role not in CREW_PERF_ROLES:
        return 403, {"error": "this login does not read crew performance"}
    now = now_ms()
    with _lock:
        c = db()
        try:
            rows = _review_traces(c)
        finally:
            c.close()
    day = 86400000
    s90, s30, s7 = now - CREW_REVIEW_DAYS * day, now - 30 * day, now - 7 * day
    reviews, crew = [], {}
    f7 = f30 = flow = fn = 0
    fsum = 0.0
    for at, rv, tr, ai in rows:
        conflict = tr["confidence"] == "conflict"
        cp = crew_trace.crew_copy(rv, tr, ai)
        cp.pop("date", None)
        if at is not None:
            cp["date"] = crew_trace.day_key(at)
        bus = tr.get("bus") or {}
        cp["regNo"] = "" if conflict else (bus.get("regNo") or "")
        cp["busId"] = None if conflict else bus.get("busId")
        cp["confidence"] = tr["confidence"]
        cp["crew"] = [] if conflict else [{"crewId": x["crewId"], "role": x["role"], "vias": list(x["vias"])}
                                          for x in tr["crew"]]
        reviews.append(cp)
        stars = rv.get("stars") if isinstance(rv.get("stars"), (int, float)) and not isinstance(rv.get("stars"), bool) else None
        if at is not None and stars:
            if at >= s7:
                f7 += 1
            if at >= s30:
                f30 += 1
                fn += 1
                fsum += stars
                flow += 1 if stars <= 2 else 0
        if conflict or at is None or at < s90:
            continue
        faults = list((ai or {}).get("faults") or [])
        for x in cp["crew"]:
            e = crew.setdefault(x["crewId"], {"n7": 0, "n30": 0, "n90": 0, "low30": 0, "counted": 0, "_sum": 0.0, "ids": []})
            e["n90"] += 1
            e["ids"].append(rv.get("id"))
            if at >= s30:
                e["n30"] += 1
                if stars and stars <= 2:
                    e["low30"] += 1
            if at >= s7:
                e["n7"] += 1
            if stars and _rv_counts_for(faults, x["role"]):
                e["counted"] += 1
                e["_sum"] += stars
    for e in crew.values():
        avg = e.pop("_sum") / e["counted"] if e["counted"] else None
        e["avg"] = round(avg, 2) if avg is not None else None
        e["score"] = _js_round((avg - 1) / 4 * 100) if avg is not None and e["counted"] >= RV_MIN_SAMPLE else None
        e["needsTalk"] = e["score"] is not None and e["score"] < RV_TALK_BELOW
    return 200, {"asOf": now, "days": CREW_REVIEW_DAYS,
                 "rule": {"minReviews": RV_MIN_SAMPLE, "below": RV_TALK_BELOW},
                 "fleet": {"n7": f7, "n30": f30, "avg30": round(fsum / fn, 2) if fn else None, "low30": flow},
                 "reviews": reviews, "crew": crew}


def crew_reviews_for(user_id):
    with _lock:
        c = db()
        try:
            me = _crew_record_for(c, user_id)
            if not me:
                return {"crewId": None, "reviews": [], "days": CREW_REVIEW_DAYS}
            _crew_review_index(c)
        finally:
            c.close()
    return {"crewId": me.get("id"), "reviews": (_CREW_RV_MEMO["ix"] or {}).get(me.get("id"), [])[:300],
            "days": CREW_REVIEW_DAYS}


def _recompute_external_cost(c, rid, data, old):
    """Contract 5: on an outside card that names a pass, externalCost is the SUM of
    `cost` over the card's returned passes. Setting, never adding, so a replay
    cannot double the vendor's charge and two passes returned from two devices
    cannot clobber each other down to one. It overwrites whatever the body said,
    after the guard judged what the body said. Nothing is written when no returned
    pass carries a figure. The scan is the one added cost on /push, and only for a
    card that is outside AND names a pass (budget in contract 8, measured by OB4)."""
    if c is None:
        return

    def eff(f):
        return data[f] if f in data else old.get(f)
    if not (eff("outside") or eff("externalVendor")) or not eff("gatePassId"):
        return
    total = v2_outside.external_cost_of(_all_passes_of_card(c, rid))
    if total is not None:
        data["externalCost"] = total


def _check_in_time(at, now):
    """The time a check-in was sent with, or None when the server takes its own `now` instead: none sent, one that is
    not a number, or one further ahead than a wrong clock is allowed."""
    try:
        at = int(at or 0)
    except (TypeError, ValueError):
        return None
    return at if at and at <= now + MAX_FUTURE_SKEW_MS else None


def _guard_write(store, rid, data, actor, existing, c=None):
    """Enforce, server-side, the rules the app promises — then merge. §4.4.

    Everything here was previously enforced only in app.js. Staff are given a
    login, not a copy of app.js, so any of it could be walked straight past with
    one authenticated HTTP request. Returns a reason to reject, or None to allow;
    may rewrite `data` in place to stamp server truth over anything the body
    claimed.

    The rules run first and the field merge second, deliberately: a guard must
    judge the payload the device actually sent. A bill a storekeeper may not edit
    has to be refused on its own contents, not on a copy the server has already
    helped along — otherwise the merge would quietly widen what each guard allows.
    One exception: on a write sent with `base` and `touched`, push() has already
    set every field the device did not change to the stored value
    (_keep_untouched), so a guard sees the stored row with the device's own change
    on it, and judges that change (contract 4.7).
    """
    reason = (_guard_rules(store, rid, data, actor, existing, c)
              or _guard_undelete(store, rid, data, actor, existing, c))
    if reason:
        return reason
    if isinstance(data, dict):
        _merge_stale_fields(store, data, existing or {})
    return None


def _guard_undelete(store, rid, data, actor, existing, c):
    """A write that brings a deleted record back is judged as its sender deleting that record would be.

    `_deleted` is never carried over from the stored copy, so that a record can be brought back, but nothing
    asked who was bringing it back: the owner deleted a duplicate job card, a mechanic's phone that had not
    pulled the delete yet synced a photo onto its copy, and the card was live again (server-bugs report,
    W1). Who may delete is decided store by store, and record by record, in `_guard_rules`; it is asked
    here rather than restated, about the record as it stood before it was deleted. Where a store has no
    rule about deleting, whoever may write a record may still bring it back."""
    if not actor or not isinstance(data, dict) or data.get("_deleted"):
        return None
    if not isinstance(existing, dict) or not existing.get("_deleted"):
        return None
    if store == "parts" and data.get("_deleted") is not False:      # a phone that has not heard of it: the part was back in stock
        return PART_GONE
    # Copies: a rule may stamp the body it is shown, and the stored copy is still to be merged.
    was = json.loads(json.dumps(existing))
    was.pop("_deleted", None)
    if _guard_rules(store, rid, dict(json.loads(json.dumps(was)), _deleted=True), actor, was, c):
        return "this was deleted, and only someone who may delete it can bring it back"
    return None


def _guard_rules(store, rid, data, actor, existing, c=None):
    """The rules themselves. Called only through `_guard_write`."""
    if not actor or not isinstance(data, dict):
        return None
    old = existing or {}

    manager = actor["role"] in MANAGER_ROLES

    if store == "gatechecks":
        reason = _guard_gatecheck(data, actor, old, manager, c)
        if reason is None:
            # The board is read only when it is stamped: at first receipt and on a change of status.
            crew = (list(_store_rows(c, "drivers", photos=False).values())
                    if c is not None and (not old or data.get("status") != old.get("status")) else ())
            hazri_close.stamp_gate(data, old, crew, now_ms())
        return reason

    if store == "hazri":
        return hazri_rules.guard_entry(rid, data, actor, old, _hazri_read(c), now_ms())

    if store == "rbalias":
        return _guard_rbalias(data, actor, old, c)

    if store == "dutylog":
        # The record a review, a complaint or a challan is traced to a crew by.
        # If it could be edited, "who drove that night" would be whatever the
        # last person to touch it wanted — so nobody edits it, owner included.
        if old:
            if data.get("_deleted"):
                return "the duty log cannot be deleted"
            # Two phones can each write the same starting row for a crew member
            # (its id is fixed per person). Keep the first; the second is a no-op,
            # not a refusal, so it never sits in a phone's quarantine.
            if old.get("reason") == "baseline" and data.get("reason") == "baseline":
                data.clear()
                data.update(old)
                return None
            return "the duty log cannot be changed once written"
        if data.get("_deleted"):
            return "the duty log cannot be deleted"
        if not data.get("crewId") or data.get("role") not in ("driver", "conductor"):
            return "a duty row needs a crew member and a seat"
        bus = data.get("busId")
        if bus is not None and not isinstance(bus, str):
            return "invalid bus"
        at = data.get("at")
        if not isinstance(at, (int, float)) or at > now_ms() + MAX_FUTURE_SKEW_MS:
            return "a duty row needs a real time"
        # Who made the change comes from the token, never the body.
        data["by"] = actor["id"]
        return None

    if store == "nightlist":
        # Tonight's running list: one record per night, edited through the evening
        # by whoever is on the duty board. Contract §5.
        #
        # Each entry's `at` is stamped from SERVER time and its `by` from the
        # token, exactly as `attendance.receivedAt`, `dutylog.by` and
        # `gatechecks.decision.at` already are. That stamp is the whole reason
        # this store is immune to §4.0's clock problem: per-bus last-write-wins
        # becomes server-ordered rather than clock-ordered, so a phone set
        # forward cannot win every tick and a phone set back cannot lose every
        # one. It is not tidying, and it is not optional.
        if data.get("_deleted"):
            return "a night that happened cannot be deleted"
        date = data.get("date")
        if not isinstance(date, str) or not _NIGHT_DATE.match(date):
            return "a night needs a date"
        # The id carries the night, so two people opening the board tonight write
        # one record rather than two (`03 §9.25`). A date that disagrees with it
        # would put one night's ticks under another night's key.
        if rid != "nl-" + date:
            return "the date and the id of a night must agree"
        buses = data.get("buses")
        if not isinstance(buses, dict):
            return "a night's buses must be an object"
        if len(buses) > NIGHTLIST_MAX_BUSES:
            return "too many buses on one night"
        now = now_ms()
        prev = old.get("buses") if isinstance(old.get("buses"), dict) else {}
        clean = {}
        for bus_id, entry in buses.items():
            if not isinstance(bus_id, str) or not bus_id or len(bus_id) > 200:
                return "invalid bus"
            if not isinstance(entry, dict) or not isinstance(entry.get("running"), bool):
                # `running: false` is a real state and is not the same as absent:
                # absent means nobody has decided about that bus tonight.
                # "Unknown" and "no" must never look alike.
                return "each bus on a night is running or not"
            was = prev.get(bus_id) if isinstance(prev.get(bus_id), dict) else None
            if was is not None and was.get("running") == entry.get("running"):
                clean[bus_id] = was          # unchanged: keep the stamp it already had
            else:
                clean[bus_id] = {"running": entry["running"], "at": now, "by": actor["id"]}
        # A bus in the stored copy that the incoming write does not mention is a
        # device that loaded the board before that tick, not somebody un-deciding
        # it — "no tick is ever lost" (§5), and a tick is taken back by setting
        # `running: false`, which is a state of its own, not by omission.
        for bus_id, was in prev.items():
            if bus_id not in clean and isinstance(was, dict):
                clean[bus_id] = was
        data["buses"] = clean
        return None

    if store == "attendance":
        # A check-in is the evidence a late penalty is charged on. Staff used to
        # be able to rewrite or delete their own rows (clearing a late mark) and,
        # by id, a colleague's. Once written, only a manager changes one.
        if old and not manager:
            return "attendance cannot be changed once recorded"
        # Whose attendance this is comes from the token, never the body —
        # otherwise anyone can mark a colleague present who never came in.
        if not old:
            data["userId"] = actor["id"]
            # When the server received it. The check-in time itself comes from
            # the phone, corrected by the server clock it last saw; a time that
            # is well before arrival is marked, so a late check-in pushed from a
            # phone set back (or held offline) cannot pass as on time unseen.
            now = now_ms()
            data["receivedAt"] = now
            at = _check_in_time(data.get("at"), now)
            if at is None:
                data["at"] = now
            elif now - at > ATTENDANCE_TRUST_MS:
                data["atUnverified"] = True
        return None

    if store in APPEND_ONLY_FOR_STAFF and not manager and actor["role"] not in FILL_EDITORS.get(store, ()):
        if old:
            return "%s entries cannot be changed once recorded" % store
        if data.get("_deleted"):
            return "%s entries cannot be deleted" % store
        return None

    if store in FILL_EDITORS and old:
        # WHO LOGGED A FILL, AND WHEN, STAY AS THEY WERE, whoever corrects it (the diesel calendar, 22 Dec). Kept, not
        # refused: the older apps send the whole of their copy, and a correction of the litres is not to come back for
        # it. A fill from before 7 Dec has no `loggedAt`: it was dated the moment it was typed, so that moment is kept
        # when its day is moved, once.
        for f in ("by", "loggedAt"):
            if old.get(f) is not None:
                data[f] = old[f]
            else:
                data.pop(f, None)
        if data.get("loggedAt") is None and isinstance(old.get("at"), (int, float)) and data.get("at") != old["at"]:
            data["loggedAt"] = old["at"]

    if store == "purchases" and actor["role"] not in MARK_PAID_ROLES:
        # Paid means money has left the business, so whoever enters the bill does not say it (owner, 22 Dec).
        if not old:
            if data.get("paymentStatus") != "pending" or data.get("paidAt") or data.get("paidBy"):
                data.update(paymentStatus="pending", paidAt=None, paidBy=None)     # a correction: their phone hears it
            return None
        if data.get("_deleted"):
            return "bills cannot be deleted"
        if not _same_except(old, data, PURCHASE_STAFF_FIELDS):
            return "a bill cannot be changed after it is entered"
        if not _same_except(old, data, ()):
            return "only the owner or a supervisor marks a bill as paid"
        return None

    if store == "driverreports" and data.get("unsafe") is not True and not (old or {}).get("unsafe"):
        data.pop("unsafe", None)            # the tick "not safe to drive" is on, or it is not there: it alerts people (push)
    if store == "driverreports" and not manager:
        if not old:
            return None
        # The reporter can take back their own mistaken report while it is still
        # open and no job hangs off it (cancelReport in app.js). Nothing else.
        mine = old.get("_createdBy") == actor["id"]
        if not mine:
            crew = _crew_record_for(c, actor["id"])
            mine = bool(crew) and old.get("driverId") == crew.get("id")
        if not mine:
            return "only the person who filed a report may change it"
        if data.get("_deleted"):
            return "reports cannot be deleted"
        if old.get("status") != "open" or old.get("jobId"):
            return "this report is already being dealt with"
        if data.get("status") not in ("open", "cancelled") or data.get("jobId"):
            return "a report can only be cancelled by its reporter"
        if not _same_except(old, data, ("status", "resolvedAt")):
            return "a report's details cannot be changed"
        return None

    if store == "trips" and actor["role"] == "driver":
        # The driver's own cash session, and only while it is open. The allowance
        # handed over and the expenses already claimed are fixed once recorded.
        crew = _crew_record_for(c, actor["id"])
        if not crew:
            return "no crew record is linked to this login"
        if data.get("driverId") != crew.get("id") or (old and old.get("driverId") != crew.get("id")):
            return "a driver can only record their own trips"
        if data.get("_deleted"):
            return "trips cannot be deleted"
        if old:
            if old.get("status") == "closed":
                return "a closed trip cannot be changed"
            if not _same_except(old, data, ("expenses", "status", "closedAt", "closedBy")):
                return "a trip's bus, allowance and start cannot be changed"
            if data.get("status") not in ("active", "closed"):
                return "invalid trip status"
            before, after = old.get("expenses") or [], data.get("expenses") or []
            if not isinstance(after, list) or after[:len(before)] != before:
                return "expenses already claimed cannot be changed or removed"

    if store == "trips" and not data.get("_deleted"):
        # Closed once, and by whom is the server's word, as a job card's close is (contract 4.4, `trips`).
        if old.get("status") == "closed":
            # A phone that had not heard of the close still sends the trip as open, with what was spent on it. The
            # lines are kept and nothing else of it: that later save used to open the trip again.
            lines = _as_list(old.get("expenses"))
            have = {_elem_key(l, ("id",)) for l in lines}
            late = [l for l in _as_list(data.get("expenses")) if _elem_key(l, ("id",)) not in have]
            for f in set(data) | set(old):
                if f not in _META:
                    if f in old:
                        data[f] = old[f]
                    else:
                        data.pop(f, None)
            if late:
                data["expenses"] = lines + late
        elif data.get("status") == "closed":
            data["closedBy"] = actor["id"]
        else:
            data.pop("closedBy", None)

    if store == "triplog" and actor["role"] == "driver":
        # A stop arrival is punctuality evidence. A driver may only log their own
        # bus, once per stop per day, and never rewrite or remove one.
        if old:
            return "a stop arrival cannot be changed once recorded"
        crew = _crew_record_for(c, actor["id"])
        if not crew or not crew.get("busId") or data.get("busId") != crew.get("busId"):
            return "a driver can only log arrivals for their own bus"
        if c is not None:
            # The comparison below is the rule. The SQL only leaves out arrivals that cannot match:
            # this read every arrival ever logged and parsed each one, inside push()'s lock, on every
            # arrival a phone sent, while every other push and pull waited (server-bugs report, P1).
            # On a year of arrivals (55,000) that read took 146 ms; through the window, 10. Rows with
            # no stamp to go by are read too, whatever their day.
            floor = _triplog_floor(data.get("day"))
            if floor is None:
                rows = c.execute("SELECT data FROM records WHERE store='triplog'").fetchall()
            else:
                rows = c.execute("SELECT data FROM records WHERE store='triplog' AND "
                                 "(updatedAt>=? OR updatedAt IS NULL OR updatedAt<=1)", (floor,)).fetchall()
            for raw, in rows:
                try:
                    t = json.loads(raw)
                except Exception:
                    continue
                if (isinstance(t, dict) and not t.get("_deleted") and t.get("busId") == data.get("busId")
                        and t.get("stopId") == data.get("stopId") and t.get("day") == data.get("day")):
                    return "this stop is already logged for today"
        return None

    if store == "drivers":
        return _guard_crew_login(data, actor, old, c)

    if store == "users":
        return _guard_users(rid, data, actor, old, c)

    if store == "meta":
        # `garage` is the shared settings row, and `away:` starts an Inbox row that was
        # put away. Anything else in this store is a device's own bookkeeping (the seed
        # flag) and has no business travelling between phones.
        if rid.startswith(_AWAY):
            return _guard_away(rid, data, actor, old)
        if rid != "garage":
            return "only the garage settings are shared"
        # The insurer list and the policy links (insurance-claim-mail-contract.md
        # §6.4), judged only when they CHANGE: v1 carries both through its own
        # saves untouched, and a v1 save must never be refused for a field it does
        # not know it is sending.
        if "insurers" in data and data["insurers"] != old.get("insurers"):
            why = claim_mail.insurers_problem(data["insurers"])
            if why:
                return why
        if "policyInsurer" in data and data["policyInsurer"] != old.get("policyInsurer"):
            why = claim_mail.policy_links_problem(data["policyInsurer"])
            if why:
                return why
        return None

    if store == "claims":
        return _guard_claim(rid, data, actor, old)

    # The insurance tracker's rules are insurance_rules' (contract §6); these lines
    # only hand them the stored copy, a way to read another record, and the clock.
    # The reader is _store_row's, so a deleted record reads as nothing.
    read = (lambda s, i: _store_row(c, s, i)) if c is not None else (lambda s, i: None)
    if store == "policies":
        return _guard_policy(rid, data, actor, old, read, c)
    if store == "claimnotes":
        return insurance_rules.guard_claimnote(rid, data, actor, old, read, now_ms())
    if store == "buses":
        # A PDF on the Insurance paper's photo (§6.4). Before any other bus rule,
        # and it returns only on a problem: the paper is judged where it changed.
        why = insurance_rules.paper_pdf_problem(data.get("docs"), old.get("docs"))
        if why:
            return why

    if store == "incidents":
        # `old-` is the id an imported old claim carries as its incident (contract 4.1).
        # No incident exists behind one, so /claim/preview answers 404 for it; a device
        # that makes one would join the claim to a made-up accident against a driver.
        if not old and isinstance(rid, str) and rid.startswith("old-"):
            return "an incident id starting old- is kept for the old claims' import"
        # v2 adds damage photos and writes the bus (contract §6.3). Only what v2
        # adds is judged, and `busId` only when it changes, so a v1 save of an old
        # record is never refused for a shape it was already stored with.
        photos = data.get("photos")
        if photos is not None:
            if not isinstance(photos, list) or not all(isinstance(p, str) for p in photos):
                return "an incident's photos must be a list of photos"
            if len(photos) > claim_mail.MAX_INCIDENT_PHOTOS:
                return "an incident holds at most %d photos" % claim_mail.MAX_INCIDENT_PHOTOS
        bus = data.get("busId")
        if bus is not None and bus != old.get("busId") and not isinstance(bus, str):
            return "an incident's bus must be a bus id"
        return None

    if store == "crewnotes":
        # A record of a conversation that can be edited afterwards is worth
        # nothing: the note everybody remembers is the one that was changed
        # after the argument. Written once, kept as written.
        if old:
            return "a conversation note cannot be edited once written"
        if data.get("_deleted"):
            return "a conversation note cannot be deleted"
        if not str(data.get("crewId") or "").strip():
            return "a note must say who it is about"
        if not str(data.get("text") or "").strip():
            return "a note must say what was said"
        # The author is whoever is signed in, never whoever the body claims.
        data["by"] = actor["id"]
        return None

    if store == "ledger":
        # The stock ledger is the audit trail for parts leaving the store. It is
        # append-only: the people it audits must not be able to edit or delete a
        # row that incriminates them.
        if old:
            return "ledger is append-only"
        if data.get("_deleted"):
            return "ledger entries cannot be deleted"
        return None

    if store == "jobcards":
        # `true` here raised out of push(), and one card the server could not read held everything else its phone had
        # to send, for good (review of 22 Dec, SRV-5). The same of a piece's history, below.
        if data.get("assignees") is not None and not isinstance(data["assignees"], list):
            return "a job card's crew must be a list"
        status = data.get("status")
        prev = old.get("status")

        # A job card is what labour and parts are billed against, and removing
        # one is the only edit that leaves nothing behind to look at afterwards.
        # It is the owner's alone — not the supervisor's, who keeps the cards
        # and would be deleting their own work. The app only ever offers the
        # button in the owner's login; this is where that actually holds.
        if actor["role"] != "owner" and data.get("_deleted") and not old.get("_deleted"):
            return "only the owner may delete a job card"

        # The away state and the vendor's money are the owner's and the
        # supervisor's on EVERY card state (contract 6.1). This used to be frozen
        # only once a card was verified, so a mechanic's phone could mark a bus
        # away, or set what the vendor charged, on an open card and the server
        # accepted it. Values are compared, so a storekeeper attaching a part to
        # an outside card -- which sends the outside fields back unchanged -- is
        # not refused. This runs on the payload as SENT; the carry-over of a
        # field the body omitted (v1's outsideLat/outsideLng) is the merge's.
        reason = v2_outside.guard_jobcard_outside(data, actor, old)
        if reason:
            return reason

        # Signed off means paid against. Staff may still attach a part the store
        # issued afterwards, but hours and parts already on the card are fixed
        # until an owner or supervisor re-opens it. (The outside fields that used
        # to be listed here are frozen above, on every state, not just this one.)
        if not manager and prev == "verified" and status == "verified":
            for f in ("labourHours",):
                if data.get(f) != old.get(f):
                    return "a verified job's hours and costs cannot be changed — re-open it first"
            new_lines = {}
            for l in data.get("partsUsed") or []:
                if isinstance(l, dict):
                    k = (l.get("partId"), bool(l.get("reused")))
                    new_lines[k] = new_lines.get(k, 0) + (l.get("qty") or 0)
            for l in old.get("partsUsed") or []:
                if isinstance(l, dict):
                    k = (l.get("partId"), bool(l.get("reused")))
                    if new_lines.get(k, 0) < (l.get("qty") or 0):
                        return "parts on a verified job cannot be removed or reduced — re-open it first"

        # A verified card is what a bill was paid against, and its bus is what
        # the repair's cost is charged to for good — both buses' cost per km
        # move with it. A supervisor correcting their own mis-pick would be
        # moving money after sign-off, so it is the owner's, and re-opening the
        # card (which unpicks the two-person check) is not needed for it.
        if prev == "verified" and status == "verified" and data.get("busId") != old.get("busId"):
            if actor["role"] != "owner":
                return "only an owner may move a verified job card to another bus"

        # Parts already issued stay on the card, whatever the incoming write
        # says. See _merge_parts_used: the write that drops one is a stale
        # device, not a correction, and the part is already out of the store.
        # The rule above still refuses a staff edit to a verified card outright,
        # so that case keeps its explanation instead of being quietly fixed.
        if not data.get("_deleted") and isinstance(old.get("partsUsed"), list):
            data["partsUsed"] = _merge_parts_used(old.get("partsUsed"), data.get("partsUsed"))

        # A mechanic works on the cards they are on, and only those.
        #
        # The app has always shown a mechanic just their own jobs, but the server
        # granted `jobcards` by role alone — so one crafted request could edit
        # any card in the garage: another mechanic's hours, a colleague's parts,
        # a job on a bus they have never touched. The rule is now held here.
        if actor["role"] == "mechanic":
            # Creating a card is how a job gets something to hang parts on. The
            # app gives a mechanic no way to do it; neither does the server.
            if not old:
                return "a mechanic cannot open a job card"
            if data.get("_deleted") and not old.get("_deleted"):
                return "a mechanic cannot delete a job card"
            # Membership is read from the card as it STANDS, never from the
            # body — otherwise "add myself to the crew" would be the way in.
            if actor["id"] not in _job_crew(old):
                return "you are not on this job"
            # Who is on the job is the supervisor's to set. Carry the stored
            # crew over whatever the body says, rather than refusing: a device
            # on an older build may send the card without `assignees`, and that
            # is a stale client, not an attack, so it must not cost the
            # mechanic the photos or hours in the same write.
            if "assignees" in old:
                data["assignees"] = old["assignees"]
            else:
                data.pop("assignees", None)
            data["assignedTo"] = old.get("assignedTo")

        # Sent back and closed again before its phone had a signal: this write is both (_sent_back), and the closing is
        # judged as any other, though the card was closed before it and is closed after it.
        afresh = status == "done" and len(_rounds(data)) > len(_rounds(old))
        # Reaching done/verified without photographs is the whole proof-of-work
        # rule. It has to hold here, not just in the browser.
        if status in ("done", "verified") and (prev not in ("done", "verified") or afresh):
            # Judged on the card as it will STAND: a field the body omits is kept.
            view = dict(old)
            view.update(data)
            if not _close_gate_met(c, rid, view):
                if v2_outside.is_outside(view):
                    return v2_outside.R_NEEDS_BILL
                return "job needs before and after photos (or a vendor bill) to close"
            # The photos of the repair that was not right are on the card still, and would close it a second time.
            last = _rounds(data)[-1:]
            if (last and status == "done" and not v2_outside.is_outside(view)
                    and _after_photos(old, data) <= (_number(last[0].get("after")) or 0)):
                return "a job sent back needs new after photos to close"

        # A verified job is the record a bill was paid against. Re-opening it is
        # how you edit a settled one: drop it back to open, add parts or hours,
        # and the cost of work that has already been signed off and paid quietly
        # changes. Sending a job back for rework is a real thing, so it is not
        # forbidden — but it is the two-person control's to do, not anyone with a
        # login who can write jobcards.
        if prev == "verified" and status != "verified":
            if actor["role"] not in ("owner", "supervisor"):
                return "only an owner or supervisor may re-open a verified job"

        # Closing is the supervisor's or the owner's. A mechanic can see the card
        # and what state it is in; they do not sign work off. The UI hides the
        # button, which stops an honest mistake — this stops the other thing.
        if status == "done" and prev != "done" and actor["role"] not in ("owner", "supervisor"):
            return "only an owner or supervisor may close a job"

        # Who closed it is server truth, so the two-person rule below cannot be
        # defeated by editing the field that it reads.
        if status == "done" and (prev != "done" or afresh):
            data["closedBy"] = actor["id"]
            data["closedAt"] = data.get("closedAt") or now_ms()
        else:
            data["closedBy"] = old.get("closedBy", data.get("closedBy"))

        if status == "verified" and prev != "verified":
            # Only the TRANSITION is an act of verifying. A job that is already
            # verified stays verified, and a later write that merely carries that
            # status along — the storekeeper attaching a part, say — is not
            # somebody signing off and must not be refused as if it were.
            if actor["role"] not in ("owner", "supervisor"):
                return "only an owner or supervisor may verify"
            # Signing off is a SECOND act, on a card somebody has already
            # closed. A single write that goes from open straight to verified is
            # one person doing both, and it was also the way around the rule
            # below: on that path `closedBy` is not server-stamped, it falls back
            # to the request body a few lines up, so a crafted push could name
            # somebody else as the closer and then sign the card itself. Requiring
            # a close first removes the transition and both holes with it.
            if prev != "done":
                return "a job must be closed before it can be signed off"
            # Nobody signs off their own close. ONE RULE FOR EVERY ROLE, the
            # owner included.
            #
            # From 15 Sep 2026 the supervisor was exempt -- the owner's decision
            # at the time, and the reason this read `and actor["role"] !=
            # "supervisor"`. The owner reversed it on 4 Nov 2026, having been
            # shown what it had come to sit beside: the same pair of hands holds
            # the parts, the cash reconciliation and the departure record, and
            # this was the signature on their own closed work as well.
            #
            # Because prev is now always "done" here, `closedBy` was stamped from
            # the token on that close and cannot have come from a body.
            closer = old.get("closedBy") or data.get("closedBy")
            if closer and closer == actor["id"]:
                return "you closed this job — someone else must verify it"
            # Signing off is an identity claim; take it from the token.
            data["verifiedBy"] = actor["id"]
            data["verifiedAt"] = now_ms()
        elif status == "verified":
            # Already signed off: carry the original sign-off, ignore the body's.
            data["verifiedBy"] = old.get("verifiedBy")
            data["verifiedAt"] = old.get("verifiedAt")
        else:
            # Never let a body carry a sign-off it did not earn.
            if old.get("status") == "verified":
                data["verifiedBy"] = old.get("verifiedBy")
                data["verifiedAt"] = old.get("verifiedAt")
            else:
                data.pop("verifiedBy", None)
                data.pop("verifiedAt", None)
        if len(_rounds(data)) > len(_rounds(old)):      # sent back by this write (_sent_back): its entry has them now
            data.update(dict.fromkeys(_CLOSING[2:] if afresh else _CLOSING))
        # Who was on the card and is not now, so their pull still matches it (v2_perms.former_crew_ids;
        # server-bugs report, W3). Server truth, as closedBy is: the body's list is never read. Judged on
        # the card as it will STAND, since the merge keeps a crew the body leaves out.
        view = dict(old)
        view.update(data)
        prev = v2_perms.former_crew_after(old, view)
        if prev or "prevAssignees" in old:
            data["prevAssignees"] = prev
        else:
            data.pop("prevAssignees", None)
        _recompute_external_cost(c, rid, data, old)
        return None

    if store == "gatepasses":
        return v2_outside.guard_gatepass(data, actor, old)

    if store == "components":
        if data.get("history") is not None and not isinstance(data["history"], list):
            return "a piece's history must be a list"
        # A piece's history is unioned by entry id (the merge below does it), and
        # the refurbishment count is DERIVED from it rather than incremented: the
        # same return pushed twice is one `return` entry and so one count.
        if not data.get("_deleted") and ("history" in data or "history" in old):
            merged = v2_outside.merge_history(old.get("history"), data.get("history"))
            data["history"] = merged
            data["refurbCount"] = v2_outside.derive_refurb_count(merged)
        return None

    return None



# AN INBOX ROW PUT AWAY FOR SEVEN DAYS (contract 4.4, `meta`; docs/v2/plan/saathi-next-follow-up-ui.md section 2). A row of
# `meta` keyed `away:` and the Inbox row's id. It takes that row off the Inbox of everybody who has one, and out of every
# count, so a gate check that waits and a driver's report are never one, whatever a phone sends.
_AWAY = "away:"
_AWAY_NEVER = ("gateDecide", "unsafe")
# The kinds it may be, and what the change log calls the ids in such a row's own (None: one that would tell nobody
# anything).
_AWAY_KINDS = {
    "stock": (None, "partId"), "outsideUnit": ("passId",), "pilferage": ("userId",), "breakdown": ("busId",),
    "challan": ("regNo",), "oldBill": ("billId",), "busPaper": ("busId", "type"), "crewPaper": ("crewId", "type"),
    "verifyJob": ("jobId",), "seat": ("busId",),
}
AWAY_MS = 7 * 86400000
AWAY_SENT_MS = 8 * 86400000              # and a day after that no phone is sent it any more (redact_for)
_AWAY_TAPS = 10


def _away_key(row):
    """The key an Inbox row is put away under (next/screens/inbox.js awayKey): `_` for what no record id may have, and cut."""
    return _UNSAFE_ID.sub("_", _AWAY + row)[:190]


def _away_tap(data):
    """The press this save is: a new random text for each, so that one press sent twice is known for one."""
    return str(data.get("tap") or "")[:60]


def _tap_known(data, stored):
    """Whether the stored row has had this press: its answer was lost, or an older copy of the row comes again."""
    taps = stored.get("taps")
    return isinstance(taps, list) and _away_tap(data) in taps


def _guard_away(rid, data, actor, old):
    """A row put away, or brought back. What it is about is read from its key, and who, when and until when are the
    server's. A press the row has had changes nothing, or the seven days would start again each time an answer is lost."""
    kind, _, thing = rid[len(_AWAY):].partition(":")
    if kind in _AWAY_NEVER:
        return "a gate check or a driver's report cannot be put away"
    if kind not in _AWAY_KINDS or not thing:
        return "only the garage settings are shared"
    if data.get("_deleted"):
        return "an Inbox row is brought back, not deleted"
    if _tap_known(data, old):
        data.clear()
        data.update(old)
        return None
    now, tap, row, was = now_ms(), _away_tap(data), data.get("row"), data.get("was")
    away = data.get("state") == "away"
    if away and rid == _away_key("pilferage:" + actor["id"]) and actor["role"] != "owner":
        return "parts you took yourself are for somebody else to put away"
    built = {k: data[k] for k in _META if k in data}
    built.update(
        key=rid, kind=kind, state="away" if away else "back", tap=tap, at=now, by=actor["id"],
        row=row[:400] if isinstance(row, str) and _away_key(row) == rid else rid[len(_AWAY):],
        was=[_number(v) or 0 for v in was[:3]] if isinstance(was, list) else [],
        taps=(_as_list(old.get("taps")) + ([tap] if tap else []))[-_AWAY_TAPS:],
        # Brought back, it says still until when it was to be away: that is no change anybody made.
        until=now + AWAY_MS if away or not _whole(old.get("until")) else old["until"])
    data.clear()
    data.update(built)
    return None


def _away_about(d):
    """What a row put away is about, for the change log: the ids in it by name, then its kind."""
    kind, _, thing = str(d.get("row") or "").partition(":")
    names = _AWAY_KINDS.get(kind) or (None,)
    said = zip(names, thing.split("/", len(names) - 1))
    return dict({name: text[:80] for name, text in said if name and text}, kind=kind)


# ----------------------------- gate check ----------------------------------
# Mirrors GATE_ITEMS in gate.js — test_gatecheck.py fails if they drift apart.
GATE_ITEMS = [("ac", True), ("blankets", True), ("cabin", True), ("charging", False),
              ("water", False), ("tyres", False), ("fuel", False), ("papers", False),
              ("safety", False), ("uniform", False)]
# Who the check is about, and what the driver proved at the start. Fixed once written.
GATE_FIXED = ("busId", "regNo", "driverId", "driverName", "userId", "startedAt", "date",
              "selfie", "faceVerified", "lat", "lng", "onDutyBoard")
# How a check may first reach the server: as its start, or with its runner's next step on it (_gate_step).
GATE_FIRST = ("open", "awaiting", "released")


def _guard_claim(rid, data, actor, old):
    """The insurance claim's write rules (insurance-claim-mail-contract.md §6.2).

    "Sent" is the server's word: claimSend writes the sent record after the mail
    server accepts, and nothing a device pushes can write, change or remove it.
    That is done by CORRECTING rather than refusing -- each server-only field is
    put back to the stored value -- because the device that most often pushes a
    claim after it was sent is the one whose draft was still in its outbox when
    the mail went, and a refusal there would quarantine a draft that no longer
    matters and tell somebody something had failed. The corrected payload is
    re-stamped by push(), so that device pulls the sent claim back."""
    inc = data.get("incidentId")
    if not isinstance(inc, str) or not inc.strip() or rid != "cl-" + inc:
        return "a claim must name its incident, as cl-<incident id>"
    sent, told = bool(old.get("sentAt")), bool(old.get("toldOtherWayAt"))
    if data.get("_deleted"):
        # Old-claims contract 6.1 rule 3: a tombstone of an old claim that was never brought in would make the
        # import answer `already` for it for ever. A stored old claim is refused below, as any told claim.
        if inc.startswith("old-") and not old:
            return insurance_rules.OLD_CLAIM_IMPORT_ONLY
        if (sent or told) and not old.get("_deleted"):
            return "a sent or told claim is never deleted"
        # A delete takes the mark off as a reopen does, so it is the owner's too.
        if (insurance_rules.is_not_claimed(old.get("closed")) and not old.get("_deleted")
                and not v2_perms.may_mark_not_claimed(actor["role"])):
            return insurance_rules.ONLY_OWNER_REOPENS
        return None

    def keep(fields):
        for k in fields:
            if k in old:
                data[k] = old[k]
            else:
                data.pop(k, None)

    keep(claim_mail.SENT_FIELDS)
    told_now = False
    if sent:
        # What went is what went: the draft and "told" are frozen with it.
        keep(claim_mail.DRAFT_FIELDS + claim_mail.TOLD_FIELDS + ("incidentId", "driverId"))
    elif told:
        keep(claim_mail.DRAFT_FIELDS + claim_mail.TOLD_FIELDS)
    else:
        why = claim_mail.draft_problem({k: data[k] for k in claim_mail.DRAFT_FIELDS if k in data})
        if why:
            return why
        if data.get("toldOtherWayAt") is not None:
            if data.get("toldHow") not in claim_mail.TOLD_HOW:
                return "say how the insurer was told: phone, portal or agent"
            at = data.get("toldOtherWayAt")
            if not isinstance(at, (int, float)) or isinstance(at, bool):
                return "the time the insurer was told must be a number"
            if at > now_ms() + MAX_FUTURE_SKEW_MS:
                return "the time the insurer was told is later than now"
            ref = data.get("toldRef")
            if ref is not None and (not isinstance(ref, str) or len(ref) > claim_mail.TOLD_REF_MAX):
                return "the reference is longer than %d characters" % claim_mail.TOLD_REF_MAX
            data["toldOtherWayBy"] = actor["id"]
            told_now = True
        else:
            keep(claim_mail.TOLD_FIELDS)
    if "claimNo" in data and data.get("claimNo") != old.get("claimNo"):
        no = data.get("claimNo")
        if no is not None and not isinstance(no, str):
            return "a claim number must be text"
        if not (sent or told or told_now):
            return "a claim number is written once the insurer has been told"
        if no and len(no) > claim_mail.CLAIM_NO_MAX:
            return "a claim number is at most %d characters" % claim_mail.CLAIM_NO_MAX
        data["claimNoBy"] = actor["id"]
        data["claimNoAt"] = now_ms()
    else:
        keep(("claimNoBy", "claimNoAt"))
    # What has happened since the insurer was told: the steps, the close and its
    # server-written log (insurance-tracker-contract.md §6.3). Last, so it judges
    # the claim after the sent and told fields above have been put back.
    return insurance_rules.guard_claim_tracking(data, actor, old, sent or told or told_now, now_ms())


# A policy's who-and-when, which a tombstone keeps from the term it retires (see _guard_policy).
_POLICY_STAMPS = ("enteredBy", "enteredAt", "changedBy", "changedAt")


def _guard_policy(rid, data, actor, old, read, c):
    """`policies` (insurance-tracker-contract.md §6.1): insurance_rules.guard_policy
    decides, and this adds the one thing that needs the table.

    A correction that moves the expiry is two records -- the new term, naming the
    old in `correctedFrom`, and a tombstone of the old, naming the new in
    `correctedTo` -- and each is judged on its own (§5.2). The rule takes the new
    term's enteredBy from the old one, which it can only read while the old one is
    live. A device sends the new term first, but nothing on the wire promises that,
    and the other order quietly named the corrector as the person who entered the
    policy. So the tombstone keeps the stamps of the term it retires, from the
    stored copy and never from the body, and a new term finding its predecessor
    already a tombstone that names it takes them from there: the same record
    whichever lands first."""
    now = now_ms()
    why = insurance_rules.guard_policy(rid, data, actor, old, read, now)
    if why or data.get("kind") != "policy":
        return why
    if data.get("_deleted"):
        # The rule accepts the tombstone without touching its stamps; a tombstone
        # whose enteredBy came from a body would lend that name to the next term.
        for f in _POLICY_STAMPS:
            if f in old:
                data[f] = old[f]
            else:
                data.pop(f, None)
        return None
    # `correctedTo` belongs to a tombstone (§4.1.3). A live term that brings one is a way back written over the
    # device's own copy of the tombstone, A -> B -> A, and kept, it would read as history on every device.
    data.pop("correctedTo", None)
    src = data.get("correctedFrom")
    if c is None or not src or (old and not old.get("_deleted")):
        return None
    row = c.execute("SELECT data FROM records WHERE store='policies' AND id=?", (src,)).fetchone()
    try:
        was = json.loads(row[0]) if row else None
    except Exception:
        was = None
    if (isinstance(was, dict) and was.get("_deleted") and was.get("correctedTo") == rid
            and was.get("enteredBy")):
        data["enteredBy"], data["enteredAt"] = was["enteredBy"], was.get("enteredAt")
        # A correction that moved the expiry is a change, by whoever corrected it:
        # what the rule stamps when it reads the old term live.
        data["changedBy"], data["changedAt"] = actor["id"], now
    return None


def _drop_unsent_claim(c, incident_id, rev):
    """The incident went, so its unsent claim goes with it (UI §13.5). A sent or told
    claim stays: it is the record of what the company told a third party. So does one
    marked not claimed: only the owner takes that mark off, and a supervisor may delete
    an accident. Returns rev."""
    cid = "cl-" + str(incident_id)
    row = c.execute("SELECT updatedAt,data FROM records WHERE store='claims' AND id=?", (cid,)).fetchone()
    if row is None:
        return rev
    try:
        old = json.loads(row[1])
    except Exception:
        return rev
    if (not isinstance(old, dict) or old.get("_deleted") or old.get("sentAt") or old.get("toldOtherWayAt")
            or insurance_rules.is_not_claimed(old.get("closed"))):
        return rev
    upd = max(now_ms(), (row[0] or 0) + 1)
    return _upsert_record(c, "claims", cid, {"id": cid, "incidentId": str(incident_id), "_deleted": True,
                                             "updatedAt": upd}, upd, rev)


# ----------------------------- insurance claim mail --------------------------
# insurance-claim-mail-contract.md §2. The rules live in claim_mail.py; this is
# the part that needs the database: read the records, hold the send lock, write
# the claim as sent once the mail server has accepted it.
#
# A request that dies between the mail server's accept and the write leaves the
# lock for this long, so a second press is told "being sent" instead of sending a
# second mail; after it, a new press is allowed (contract §5 names the residual).
CLAIM_LOCK_TTL_MS = 10 * 60 * 1000
# A mail the server accepted is recorded as sent with this many tries, CLAIM_RECORD_WAIT_S apart, before the
# claim is marked "went, not recorded" (contract §5, §12.4). The test sets the wait to 0.
CLAIM_RECORD_TRIES = 3
CLAIM_RECORD_WAIT_S = 0.3
# Test seams: a stand-in for smtplib and for the photo store's HTTP GET. Never set
# in production; None means the real thing.
CLAIM_SMTP = None
CLAIM_HTTP_GET = None


def _claim_refusal(code, status, error, **extra):
    return status, dict({"ok": False, "code": code, "error": error}, **extra)


def _claim_request(body):
    """(incidentId, draft, problem) from a claimPreview/claimSend body."""
    body = body if isinstance(body, dict) else {}
    iid = body.get("incidentId")
    if not isinstance(iid, str) or not iid.strip() or len(iid) > 200 or _UNSAFE_ID.search(iid):
        return None, None, "say which accident: incidentId"
    draft = body.get("draft")
    why = claim_mail.draft_problem(draft)
    return iid, (draft or {}), why


def _claim_inputs(c, iid, draft):
    """Every record the claim is built from. No fleet-wide read: one incident, one claim, one bus and its
    policies, one crew record, the settings row (UX §6, "the slowest machine")."""
    row = c.execute("SELECT data FROM records WHERE store='incidents' AND id=?", (iid,)).fetchone()
    incident, state = None, "missing"
    if row is not None:
        try:
            incident = json.loads(row[0])
        except Exception:
            incident = None
        state = "deleted" if (not isinstance(incident, dict) or incident.get("_deleted")) else "live"
    claim = _store_row(c, "claims", "cl-" + iid) or {}
    fields = claim_mail.resolve(incident or {}, claim, draft)
    bus = _store_row(c, "buses", fields["busId"]) if fields["busId"] else None
    driver = _store_row(c, "drivers", (incident or {}).get("driverId")) if (incident or {}).get("driverId") else None
    garage = _store_row(c, "meta", "garage") or {}
    return {"incident": incident if state == "live" else None, "state": state, "claim": claim,
            "bus": bus, "driver": driver, "garage": garage, "policies": _bus_policies(c, fields["busId"]) if bus else []}


def _bus_policies(c, bus_id):
    """The live policy records of one bus. LIKE is only a pre-filter (an underscore in a bus id matches any letter),
    so the record's own busId decides."""
    out = []
    for raw, in c.execute("SELECT data FROM records WHERE store='policies' AND id LIKE ?",
                          ("po-%s-%%" % bus_id,)).fetchall():
        try:
            d = json.loads(raw)
        except Exception:
            continue
        if isinstance(d, dict) and not d.get("_deleted") and d.get("busId") == bus_id:
            out.append(d)
    return out


def _claim_build(inp, draft, me, cfg):
    return claim_mail.build(inp["incident"], inp["claim"], draft, inp["bus"], inp["driver"], inp["garage"],
                            (me or {}).get("name") or "", now_ms(), company_cc=cfg["cc"], policies=inp["policies"])


def _claim_sent_answer(claim):
    return 200, {"ok": True, "sent": True, "already": True, "claim": claim,
                 "sentByName": claim.get("sentByName") or claim.get("sentBy"), "sentAt": claim.get("sentAt")}


def _not_claimed(claim):
    """The stored close when the claim is closed as "not claiming this one" (insurance-tracker-contract.md §4.3),
    else None. The sheet offers no Send on one, so only a stale sheet asks the routes about it."""
    closed = (claim or {}).get("closed")
    return closed if insurance_rules.is_not_claimed(closed) else None


def _claim_incident_refusal(inp):
    if inp["state"] == "missing":
        return _claim_refusal("incident_not_on_server", 404,
                              "This accident has not reached the server yet. Wait for it to send, then try again.")
    if inp["state"] == "deleted":
        return _claim_refusal("incident_gone", 410, "This accident was deleted. Its draft went with it.")
    if str(inp["incident"].get("type") or "").lower() != "accident":
        return _claim_refusal("not_an_accident", 409, "Only an accident has an insurance claim.")
    return None


def claim_import_old(me, body):
    """POST /claim/import-old -> (status, body): the owner brings a batch of the old tracker's claims in
    (old-claims-in-app-contract.md 2.1, 2.2, 5). One transaction for the whole batch: all of it or none of it, so a
    claim never lands without its note and a dropped connection leaves nothing to clean up."""
    if not me:
        return _claim_refusal("unauthorized", 401, "unauthorized")
    if not v2_perms.may_import_old_claims(me.get("role")):
        return _claim_refusal("no_permission", 403, "This login may not bring in old claims.")
    items = body.get("claims") if isinstance(body, dict) else None
    if not isinstance(items, list) or not 1 <= len(items) <= old_claims.BATCH_MAX:
        return _claim_refusal("bad_request", 400, "send claims: a list of 1 to %d old claims" % old_claims.BATCH_MAX)
    at = now_ms()
    today = claim_mail.iso_day(at)
    results, added = [], 0
    with _lock:
        c = db()
        try:
            # First: on Postgres this takes the rev lock, and the existence read below must come after it, so a
            # second batch at the same moment reads what the first one committed (contract 5).
            rev = _base_rev(c)
            ids = sorted({old_claims.old_claim_id(i.get("trackerId")) for i in items
                          if isinstance(i, dict) and old_claims.tracker_id_ok(i.get("trackerId"))})
            exists = set()
            if ids:   # any state: a tombstone is a row, and a row means `already`
                exists = {r[0] for r in c.execute("SELECT id FROM records WHERE store='claims' AND id IN (%s)"
                                                  % ",".join("?" * len(ids)), ids).fetchall()}
            claims = [d for d in _live_store(c, "claims") if not old_claims.is_old_claim_id(d.get("id"))]
            buses = _live_store(c, "buses")
            ctx = {"exists": exists, "seen": set(), "claims": claims, "buses": buses, "today": today}
            for item in items:
                j = old_claims.judge(item, ctx)
                tid = item["trackerId"].strip() if isinstance(item, dict) and isinstance(item.get("trackerId"), str) else ""
                row = {"trackerId": tid, "claimId": old_claims.old_claim_id(tid), "outcome": j["outcome"]}
                if j["outcome"] == "added":
                    claim, note, off = old_claims.build(item, me, at, buses)
                    rev = _upsert_record(c, "claims", claim["id"], claim, at, rev)
                    if note:
                        rev = _upsert_record(c, "claimnotes", note["id"], note, at, rev)
                    if off:
                        row["linksOff"] = off
                    added += 1
                elif j["outcome"] == "refused":
                    row.update(code=j["code"], reason=j["reason"], field=j["field"], match=j["match"])
                results.append(row)
            c.commit()
        except Exception:
            try:
                c.rollback()
            except Exception:
                pass
            return _claim_refusal("unavailable", 503, "Nothing was brought in. Try again.")
        finally:
            c.close()
    already = sum(1 for r in results if r["outcome"] == "already")
    return 200, {"ok": True, "at": at, "added": added, "already": already,
                 "refused": len(results) - added - already, "results": results}


def _live_store(c, store):
    """The live records of one store, read by store alone (the (store, rev) index), as dicts."""
    out = []
    for raw, in c.execute("SELECT data FROM records WHERE store=?", (store,)).fetchall():
        try:
            d = json.loads(raw)
        except Exception:
            continue
        if isinstance(d, dict) and not d.get("_deleted"):
            out.append(d)
    return out


def claim_preview(me, body):
    """POST /claim/preview -> (status, body). Writes nothing, but for a mail that went and was not recorded,
    which it records from its marker (contract §12.4)."""
    if not me:
        return _claim_refusal("unauthorized", 401, "unauthorized")
    if not v2_perms.may_draft_claim(me.get("role")):
        return _claim_refusal("no_permission", 403, "This login may not prepare claims.")
    iid, draft, why = _claim_request(body)
    if why:
        return _claim_refusal("bad_request", 400, why)
    cfg = claim_mail.config()
    with _lock:
        c = db()
        try:
            inp = _claim_inputs(c, iid, draft)
        finally:
            c.close()
    claim = inp["claim"]
    head = {"ok": True, "incidentId": iid, "claimId": "cl-" + iid, "mailSet": claim_mail.mail_set(cfg),
            "maySend": v2_perms.may_send_claim(me.get("role"))}
    if not claim.get("sentAt"):
        # A mail that went and was not recorded is recorded now, from its marker; or said, if it still cannot be.
        healed, got = _claim_heal("cl-" + iid)
        if healed == "healed":
            claim = got
        elif healed == "went":
            sent = got.get("sent") or {}
            return 200, dict(head, state="draft", stoppers=[], warnings=[], subject=sent.get("sentSubject") or "",
                             body=sent.get("sentBody") or "", to=(sent.get("sentTo") or [None])[0],
                             cc=sent.get("sentCc") or [], attachments=[], digest="",
                             wentNotRecorded={"to": (sent.get("sentTo") or [None])[0], "at": sent.get("sentAt"),
                                              "byName": sent.get("sentByName")})
    if claim.get("sentAt"):
        # What went, not what would go now: the papers may have changed since.
        return 200, dict(head, state="sent", stoppers=[], warnings=[], subject=claim.get("sentSubject") or "",
                         body=claim.get("sentBody") or "", to=(claim.get("sentTo") or [None])[0],
                         cc=claim.get("sentCc") or [], attachments=[], digest="")
    refused = _claim_incident_refusal(inp)
    if refused:
        return refused
    preview, _ = _claim_build(inp, draft, me, cfg)
    nc = _not_claimed(claim)
    if nc:
        # The first stopper: nothing else on the sheet matters until it is reopened (insurance-tracker-contract.md
        # §2.1). It does not move the digest, so the mail shown is still the mail a reopened claim would send.
        preview["stoppers"] = [{"code": "not_claimed", "by": nc.get("by"), "at": nc.get("at")}] + preview["stoppers"]
    return 200, dict(head, state="told" if claim.get("toldOtherWayAt") else "draft", **preview)


def _claim_lock(cid, me):
    """(mine, held): `mine` is this request's lock value, or None with `held` saying whose it is."""
    k = "claimsend:" + cid
    mine = json.dumps({"by": me.get("id"), "name": me.get("name"), "at": now_ms(), "n": uuid.uuid4().hex})
    for _ in range(2):
        with _lock:
            c = db()
            try:
                c.execute("INSERT INTO sys(k,v) VALUES(?,?) ON CONFLICT(k) DO NOTHING", (k, mine))
                c.commit()
                row = c.execute("SELECT v FROM sys WHERE k=?", (k,)).fetchone()
                if row and row[0] == mine:
                    return mine, None
                try:
                    held = json.loads(row[0]) if row else {}
                except Exception:
                    held = {}
                # A marker that says the mail went is never taken over, however old: only the claim's record clears it.
                if row and not held.get("went") and now_ms() - int(held.get("at") or 0) > CLAIM_LOCK_TTL_MS:
                    c.execute("DELETE FROM sys WHERE k=? AND v=?", (k, row[0]))
                    c.commit()
                    continue
                return None, held
            finally:
                c.close()
    return None, {}


def _claim_unlock(cid, mine):
    with _lock:
        c = db()
        try:
            c.execute("DELETE FROM sys WHERE k=? AND v=?", ("claimsend:" + cid, mine))
            c.commit()
        finally:
            c.close()


def _claim_files(internal):
    """The ticked attachments as files, fetched from this server's own storage (contract §7.3)."""
    files, not_ours, failed = [], [], []
    for it in internal["items"]:
        if not it["ticked"]:
            continue
        try:
            data, mime = claim_mail.load_attachment(
                it["src"], R2_PUBLIC_URL if _USE_R2 else "", UPLOADS, _UPLOAD_NAME,
                http_get=CLAIM_HTTP_GET or _claim_photo_get)
        except claim_mail.NotOurs:
            not_ours.append({"key": it["key"], "name": it["name"]})
            continue
        except claim_mail.FetchFailed:
            failed.append({"key": it["key"], "name": it["name"]})
            continue
        files.append({"key": it["key"], "name": it["name"], "data": data, "mime": mime})
    if not_ours:
        raise claim_mail.ClaimRefusal(
            "photo_not_on_server", 422, "Not sent. These are not on the server yet: %s." % ", ".join(
                i["name"] for i in not_ours), items=not_ours)
    if failed:
        raise claim_mail.ClaimRefusal(
            "attachment_unreachable", 502, "Not sent. The photo store did not answer for: %s." % ", ".join(
                i["name"] for i in failed), items=failed)
    return files


def _claim_sent_fields(cid, iid, inp, internal, preview, me, cfg, msg, cc_all, refused):
    """What the claim says once its mail went: the server's own word, stamped the moment SMTP accepted it."""
    fields = internal["fields"]
    return {"id": cid, "incidentId": iid, "driverId": (inp["incident"] or {}).get("driverId"),
            "busId": fields["busId"], "accidentAt": fields["accidentAt"], "place": fields["place"],
            "note": fields["note"], "photos": fields["photos"], "attach": fields["attach"],
            "sentAt": now_ms(), "sentBy": me.get("id"), "sentByName": me.get("name") or me.get("id"),
            "sentFrom": cfg["sender"], "sentTo": [internal["to"]], "sentCc": cc_all,
            "sentRefused": sorted(refused or {}), "sentSubject": preview["subject"],
            "sentBody": preview["body"], "sentAttached": internal["names"],
            "sentMessageId": msg["Message-ID"], "sentInsurerId": (internal["insurer"] or {}).get("id"),
            "sentPolicy": internal["policy"],
            "_by": me.get("id"), "_byRole": me.get("role"), "_org": "mahalaxmi"}


def _claim_put_sent(cid, sent):
    """The claim as sent, in one write with a fresh rev, so every owner and supervisor device pulls it."""
    with _lock:
        c = db()
        try:
            row = c.execute("SELECT updatedAt,data FROM records WHERE store='claims' AND id=?", (cid,)).fetchone()
            try:
                old = json.loads(row[1]) if row else {}
            except Exception:
                old = {}
            old = old if isinstance(old, dict) else {}
            data = {k: v for k, v in old.items() if k != "_deleted"}
            now = now_ms()
            data.update(sent)
            if not old.get("_createdBy"):
                data["_createdBy"], data["_createdRole"] = sent.get("_by"), sent.get("_byRole")
            upd = max(now, (row[0] or 0) + 1 if row else 0)
            rev = _base_rev(c)
            _upsert_record(c, "claims", cid, data, upd, rev)
            c.commit()
            return data
        finally:
            c.close()


def _claim_record(cid, sent):
    """Record a mail that went, trying CLAIM_RECORD_TRIES times. The claim, or None if every try failed."""
    for n in range(CLAIM_RECORD_TRIES):
        if n:
            time.sleep(CLAIM_RECORD_WAIT_S * n)
        try:
            return _claim_put_sent(cid, sent)
        except Exception as e:
            print("claim send: %s not recorded, try %d: %s" % (cid, n + 1, type(e).__name__))
    return None


def _claim_mark_went(cid, mine, sent):
    """Turn this send's lock into a marker that the mail went, carrying the record to write. _claim_lock never
    takes it over and _claim_heal writes the record from it. False if even this could not be written; the lock
    row is then left as it is, with its 10 minutes (contract §5, the residual)."""
    held = json.loads(mine)
    held.update({"went": True, "sent": sent})
    for n in range(CLAIM_RECORD_TRIES):
        if n:
            time.sleep(CLAIM_RECORD_WAIT_S * n)
        try:
            with _lock:
                c = db()
                try:
                    c.execute("UPDATE sys SET v=? WHERE k=? AND v=?", (json.dumps(held), "claimsend:" + cid, mine))
                    c.commit()
                    return True
                finally:
                    c.close()
        except Exception as e:
            print("claim send: %s marker not written, try %d: %s" % (cid, n + 1, type(e).__name__))
    return False


def _claim_heal(cid):
    """A claim whose mail went but was not recorded: ("healed", claim) once the record is written from the
    marker (the marker is then gone), ("went", marker) while it still cannot be, (None, None) for any other."""
    with _lock:
        c = db()
        try:
            row = c.execute("SELECT v FROM sys WHERE k=?", ("claimsend:" + cid,)).fetchone()
        finally:
            c.close()
    try:
        held = json.loads(row[0]) if row else None
    except Exception:
        held = None
    if not isinstance(held, dict) or not held.get("went") or not isinstance(held.get("sent"), dict):
        return None, None
    try:
        claim = _claim_put_sent(cid, held["sent"])
    except Exception as e:
        print("claim send: %s still not recorded: %s" % (cid, type(e).__name__))
        return "went", held
    with _lock:
        c = db()
        try:
            c.execute("DELETE FROM sys WHERE k=? AND v=?", ("claimsend:" + cid, row[0]))
            c.commit()
        finally:
            c.close()
    print("claim send: %s recorded from its marker" % cid)
    return "healed", claim


def _claim_went_refusal(held, status):
    sent = held.get("sent") or {}
    to = (sent.get("sentTo") or [None])[0]
    return _claim_refusal("sent_not_recorded", status,
                          "The mail went to %s but was not saved. Do not send it again; ask the owner." % (to or "the insurer"),
                          address=to, sentAt=sent.get("sentAt"), byName=sent.get("sentByName"))


def claim_send(me, body):
    """POST /claim/send -> (status, body). The order is the contract's §2.2, first failure answering."""
    if not me:
        return _claim_refusal("unauthorized", 401, "unauthorized")
    if not v2_perms.may_send_claim(me.get("role")):
        return _claim_refusal("no_permission", 403, "This login may not send claims.")
    iid, draft, why = _claim_request(body)
    if why:
        return _claim_refusal("bad_request", 400, why)
    cid = "cl-" + iid
    with _lock:
        c = db()
        try:
            inp = _claim_inputs(c, iid, draft)
        finally:
            c.close()
    if inp["claim"].get("sentAt"):
        return _claim_sent_answer(inp["claim"])
    healed, got = _claim_heal(cid)
    if healed == "healed":
        return _claim_sent_answer(got)
    if healed == "went":
        return _claim_went_refusal(got, 409)
    refused = _claim_incident_refusal(inp)
    if refused:
        return refused
    nc = _not_claimed(inp["claim"])
    if nc:
        # After "already sent?" and the incident checks, before told_other_way (insurance-tracker-contract.md §2.1).
        return _claim_refusal("not_claimed", 409, "This claim is closed as not claimed. Reopen it first. Nothing is sent.",
                              by=nc.get("by"), at=nc.get("at"))
    if inp["claim"].get("toldOtherWayAt"):
        return _claim_refusal("told_other_way", 409, "This claim is recorded as told another way. Nothing is sent.",
                              toldOtherWayAt=inp["claim"]["toldOtherWayAt"])
    cfg = claim_mail.config()
    if not claim_mail.mail_set(cfg):
        return _claim_refusal("mail_not_set", 503, "Email is not set up on the server.")
    preview, internal = _claim_build(inp, draft, me, cfg)
    if preview["stoppers"]:
        first = preview["stoppers"][0]
        return _claim_refusal(first["code"], 409, claim_mail.stopper_words(first), stoppers=preview["stoppers"])
    # No digest, or another one: nothing goes that the sender has not been shown. The preview comes back with the
    # refusal, so the sheet draws what would go and the next press sends it (contract §2.2, §12.5).
    want = (body or {}).get("digest")
    if not isinstance(want, str) or not want or want != preview["digest"]:
        full = dict({"ok": True, "state": "draft", "incidentId": iid, "claimId": cid,
                     "mailSet": True, "maySend": True}, **preview)
        return _claim_refusal("preview_changed", 409,
                              "What would be sent has changed since it was shown. Look again, then send."
                              if want else "The mail has not been shown yet. Look at it, then send.",
                              preview=full)
    mine, held = _claim_lock(cid, me)
    if not mine and held.get("went"):
        return _claim_went_refusal(held, 409)
    if not mine:
        return _claim_refusal("sending", 409, "This claim is being sent by %s now." % (held.get("name") or "someone"),
                              byName=held.get("name"), since=held.get("at"))
    keep_lock = False
    try:
        with _lock:
            c = db()
            try:
                again = _store_row(c, "claims", cid) or {}
            finally:
                c.close()
        if again.get("sentAt"):
            return _claim_sent_answer(again)
        files = _claim_files(internal)
        over = claim_mail.over_limit(files, cfg["maxMb"])
        if over:
            return _claim_refusal("too_large", 413, "Too large for one mail (%g MB is the limit). These will not go: %s."
                                  % (cfg["maxMb"], ", ".join(o["name"] for o in over)), limitMb=cfg["maxMb"], items=over)
        cc_all = []
        for a in internal["cc"] + cfg["cc"]:
            if a.lower() != (internal["to"] or "").lower() and a.lower() not in [x.lower() for x in cc_all]:
                cc_all.append(a)
        try:
            msg = claim_mail.make_message(cfg, internal["to"], cc_all, preview["subject"], preview["body"], files)
        except claim_mail.BadValue as e:
            return _claim_refusal("bad_request", 400, "This value cannot go in the mail: %s." % e.field, field=e.field)
        refused_cc = claim_mail.send(cfg, msg, internal["to"], [internal["to"]] + cc_all, smtp_module=CLAIM_SMTP)
        sent = _claim_sent_fields(cid, iid, inp, internal, preview, me, cfg, msg, cc_all, refused_cc)
        claim = _claim_record(cid, sent)
        if claim is None:
            # The mail went: no press may send another, now or in ten minutes (contract §5, §12.4). The lock
            # becomes a marker that only the claim's own record clears.
            keep_lock = True
            marked = _claim_mark_went(cid, mine, sent)
            print("claim send: %s accepted by the mail server but not recorded (marker %s)" % (cid, "kept" if marked else "NOT kept"))
            return _claim_went_refusal({"sent": sent}, 500)
        print("claim send: %s sent by %s" % (cid, me.get("id")))
        return 200, {"ok": True, "sent": True, "already": False, "claim": claim}
    except claim_mail.ClaimRefusal as e:
        print("claim send: %s refused: %s" % (cid, e.code))
        return e.status, e.body()
    finally:
        if not keep_lock:
            _claim_unlock(cid, mine)


def _gate_outcome(items):
    """'pass', 'fail' or 'incomplete' — the same rule as Gate.outcome()."""
    items = items if isinstance(items, dict) else {}
    failed = False
    for key, needs_photo in GATE_ITEMS:
        it = items.get(key)
        if not isinstance(it, dict):
            return "incomplete"
        if it.get("ok") is True:
            if needs_photo and not it.get("photo"):
                return "incomplete"
        elif it.get("ok") is False:
            if not str(it.get("note") or "").strip():
                return "incomplete"
            failed = True
        else:
            return "incomplete"
    return "fail" if failed else "pass"


def _gate_items_problem(status, items):
    """Why a check cannot go to `status` with these items, or None."""
    verdict = _gate_outcome(items)
    if status == "released" and verdict != "pass":
        return "a bus can only be released when every item passed"
    if status == "awaiting" and verdict != "fail":
        return "only a check with a failed item goes to the office"
    return None


def _gate_failed(items):
    items = items if isinstance(items, dict) else {}
    return [k for k, _ in GATE_ITEMS if isinstance(items.get(k), dict) and items[k].get("ok") is False]


def _gate_step(data):
    """What whoever runs a check has done with it, judged by its answers and stamped with the server's time: left it
    open, sent it to the office, or passed it. None, or why it is refused.

    The check may be one the server has never seen. It starts open; run with no signal, the push of its start lost
    too, it comes for the first time as sent or as passed. That is its start and that step, one after the other, and
    is judged as both. Refused for not being open, it was refused at every Retry, and all ten answers had to be given
    again."""
    status, sid = data.get("status"), data.get("serviceId")
    if sid is not None and (not isinstance(sid, str) or len(sid) > 30 or _UNSAFE_ID.search(sid)):
        return "invalid service"
    if status == "open":
        return None
    why = _gate_items_problem(status, data.get("items"))
    if why:
        return why
    if status == "released":
        data["releasedAt"] = now_ms()
        return None
    if status == "awaiting":
        data["sentAt"] = now_ms()
        return None
    return "invalid gate check status"


def _guard_gatecheck(data, actor, old, manager, c):
    """The rules of the departure checklist, enforced where a modified app
    cannot skip them. A driver can only fill in their own check and can only
    release it if every item passed; a failed one goes to the office. Only the
    owner or a supervisor decides go/hold, and only with a reason. Nobody can
    delete a check or change who did it, when, and the selfie that proved it."""
    if data.get("_deleted"):
        return "a gate check cannot be deleted"
    status, was = data.get("status"), (old or {}).get("status")
    # Filling in a check belongs to whoever STARTED it, not to a role. A driver
    # fills in their own; a supervisor running the evening's round fills in the
    # ones they started. The rules below are about the check -- items, the
    # failed-item record, release and escalation -- and they are identical
    # either way, so they are reached by both rather than written twice.
    manager_fill = bool(manager and old and old.get("userId") == actor["id"]
                        and was in ("open", "held"))
    if actor["role"] == "driver" or manager_fill:
        if actor["role"] == "driver":
            crew = _crew_record_for(c, actor["id"])
            if not crew:
                return "no crew record is linked to this login"
            if data.get("driverId") != crew.get("id") or (old and old.get("driverId") != crew.get("id")):
                return "a driver can only fill in their own gate check"
            # Theirs is the one they started, which is the one they are sent (v2_perms OWN_ROWS_ONLY): a round the office
            # runs names the driver too. Judged on the stored check, not on what the push says of it: with `base` and
            # `touched` the server fills in every field a push leaves out (_keep_untouched), so the id alone released a
            # bus the supervisor was holding back for a tyre (review of 22 Dec). A push of the whole check, as phones
            # sent before, needed a copy the driver never had.
            if old and old.get("userId") != actor["id"]:
                return "a driver can only fill in their own gate check"
        if data.get("decision") != (old or {}).get("decision"):
            return "only the office can approve or hold a bus"
        if not old:                                  # a driver starting their own
            if status not in GATE_FIRST:
                return "a gate check starts open"
            if not data.get("busId") or data.get("busId") != crew.get("busId"):
                return "a gate check is for the driver's own bus"
            at = data.get("startedAt")
            if not isinstance(at, (int, float)) or at > now_ms() + MAX_FUTURE_SKEW_MS:
                return "a gate check needs a real start time"
            data["userId"] = actor["id"]
            return _gate_step(data)
        if any(data.get(k) != old.get(k) for k in GATE_FIXED):
            return "who did the check, when and the selfie cannot be changed"
        # Every item that has ever failed on this check stays on record, so a
        # re-check that turns a failed item into a pass is visible to the office.
        data["failedBefore"] = sorted(set(old.get("failedBefore") or []) | set(_gate_failed(old.get("items"))))
        if was not in ("open", "held"):
            if data != old and (status != was or data.get("items") != old.get("items")):
                return "this check is already with the office or released"
            return None
        return _gate_step(data)
    if not manager:
        return "role may not write this store"
    # Owner / supervisor. Two things: START a round, and decide go or hold.
    if not old:
        # A supervisor-run gate round. The owner's decision of 4 Nov 2026
        # (DECISIONS.md section 12): drivers have logins and do not use them, so
        # the departure check is recorded by somebody actually holding a phone --
        # keeping all ten items, the hold, and the driver's photograph, so the
        # record still evidences who took which bus out.
        #
        # This answered "a gate check is started by the driver at the bus" until
        # now, which blocked that screen outright. The driver path above is NOT
        # loosened: a driver still may only check their own bus.
        if status not in GATE_FIRST:
            return "a gate check starts open"
        if data.get("decision") is not None:
            return "a gate check cannot be decided before it exists"
        at = data.get("startedAt")
        if not isinstance(at, (int, float)) or at > now_ms() + MAX_FUTURE_SKEW_MS:
            return "a gate check needs a real start time"
        bus = data.get("busId")
        if not bus or not isinstance(bus, str):
            return "a gate check is for one bus"
        # The driver has to be named, and has to be the crew on THAT bus, or a
        # round could attribute a departure to somebody who was not taking it.
        crew = _crew_by_id(c, data.get("driverId"))
        if not crew:
            return "a gate check names the driver taking the bus out"
        if crew.get("busId") != bus:
            return "that driver is not crewed to this bus"
        data["driverName"] = crew.get("name") or data.get("driverName") or ""
        # `userId` is who DID the check and comes from the token; `driverId` is
        # who is taking the bus out. In this flow they are two different people
        # and the record has to say so -- that separation is the whole reason the
        # photograph still means something.
        data["userId"] = actor["id"]
        return _gate_step(data)
    if was != "awaiting" or status not in ("approved", "held"):
        return "only a check waiting for the office can be approved or held"
    # Nobody decides on a check they performed themselves. The same rule as a
    # job card's second signature, and for the same reason: with drivers out of
    # this flow, one pair of hands would otherwise do the check, fail it, and
    # clear it. Another manager or the owner decides.
    if old.get("userId") == actor["id"]:
        return "you ran this check \u2014 somebody else decides go or hold"
    keep = {k: v for k, v in old.items()
            if k not in ("status", "decision", "pastDecisions", "updatedAt", "_by", "_byRole", "_org")}
    if any(data.get(k) != v for k, v in keep.items()):
        return "the office decides go or hold; it does not change the check"
    dec = data.get("decision")
    if not isinstance(dec, dict) or not str(dec.get("reason") or "").strip():
        return "approving or holding a bus needs a reason"
    dec["by"] = actor["id"]
    dec["byRole"] = actor["role"]
    dec["at"] = now_ms()
    dec["verdict"] = "go" if status == "approved" else "hold"
    # A hold, then a re-check, then a go: the hold stays on record.
    past = list(old.get("pastDecisions") or [])
    if isinstance(old.get("decision"), dict):
        past.append(old["decision"])
    data["pastDecisions"] = past
    return None


# ----------------------------- redPro ingest --------------------------------
# The office collector reads redPro (redBus's operator portal) with the office's
# own login and posts what it read here: reviews, complaints, redBus's vehicle/
# driver assignment for today, and the list of services. Garage Saathi then
# traces a review to a bus and a crew (trace.js). Only the collector writes
# these stores (SERVER_INGEST_ONLY); every phone just reads them.
#
# Passengers' names, phones and e-mails never reach this server: the collector
# drops them, and every row is rebuilt here from an allow-list of fields, so a
# collector that ever sent them would still have them thrown away.
def _read_secret(env_name, filename):
    t = os.environ.get(env_name, "").strip()
    if t:
        return t
    for p in (os.path.join(os.path.dirname(os.path.abspath(__file__)), filename),
              "/etc/secrets/" + env_name):
        try:
            with open(p) as f:
                v = f.read().strip()
                if v:
                    return v
        except Exception:
            pass
    return ""


REDPRO_INGEST_TOKEN = _read_secret("REDPRO_INGEST_TOKEN", ".redpro_ingest_token")
_REDPRO_TOKEN_OK = len(REDPRO_INGEST_TOKEN) >= 24
# The scheduler's token (GitHub Actions, .github/workflows/ai-jobs.yml): it can only START the AI
# jobs (/ai/reviews, /ai/names, /ai/gate, /ai/core, /ai/reports, /ai/coaching, /ai/digest,
# /ai/insurance), never write data, so a leak of it costs at most some Claude calls, which each job
# caps per day, and an insurance reminder sent to our own numbers when it was due anyway.
# It also starts bus timing's /bus/tick, which writes only bus timing's own computed tables (bt_*) and
# sends the daily late report at most once a day to the BUS_REPORT_TO addresses the owner set.
AI_CRON_TOKEN = os.environ.get("AI_CRON_TOKEN", "").strip()


def _ai_trigger_ok(auth_header):
    """A machine allowed to start the AI jobs: the redPro extension or the scheduler."""
    if _REDPRO_TOKEN_OK and _secret_eq(auth_header, "Bearer " + REDPRO_INGEST_TOKEN):
        return True
    return len(AI_CRON_TOKEN) >= 24 and _secret_eq(auth_header, "Bearer " + AI_CRON_TOKEN)
REDPRO_STORES = ("rbservices", "rbreviews", "rbcomplaints", "rbassign")
_REDPRO_MAX_ROWS = 2000           # one request; the collector pages bigger pulls


def _s(v, n=200):
    return v.strip()[:n] if isinstance(v, str) else ("" if v is None else str(v)[:n])


def _ist_day(ms):
    return time.strftime("%Y-%m-%d", time.gmtime(ms / 1000 + 5.5 * 3600))


def _listed(v):
    """A list as it is, and nothing for what is none: one odd row of the collector's page lost all the others."""
    return v if isinstance(v, list) else []


def _clean_review(r):
    rid = _s(r.get("reviewId") or r.get("tin"), 60)
    if not rid or _UNSAFE_ID.search(rid):
        return None
    stars = r.get("stars")
    return {"id": "rv-" + rid, "reviewId": rid, "tin": _s(r.get("tin"), 40), "pnr": _s(r.get("pnr"), 30),
            "routeId": _s(r.get("routeId"), 30), "source": _s(r.get("source"), 80), "dest": _s(r.get("dest"), 80),
            "boardAt": _s(r.get("boardAt"), 25), "fare": _s(r.get("fare"), 20),
            "seats": [_s(x, 10) for x in _listed(r.get("seats"))][:12],
            "stars": stars if isinstance(stars, (int, float)) and 1 <= stars <= 5 else None,
            "submittedOn": _s(r.get("submittedOn"), 25), "comment": _s(r.get("comment"), 2000),
            "tags": [_s(x, 60) for x in _listed(r.get("tags"))][:12],
            "reviewStatus": _s(r.get("reviewStatus"), 30), "replied": bool(r.get("replied"))}


def _clean_complaint(r):
    cn = _s(r.get("caseNumber"), 40)
    if not cn or _UNSAFE_ID.search(cn):
        return None
    return {"id": "cs-" + cn, "caseNumber": cn, "pnr": _s(r.get("pnr"), 30), "doj": _s(r.get("doj"), 25),
            "createdAt": _s(r.get("createdAt"), 25), "status": _s(r.get("status"), 40),
            "issue": _s(r.get("issue"), 200), "source": _s(r.get("source"), 80), "dest": _s(r.get("dest"), 80),
            "amount": _s(r.get("amount"), 30), "seats": r.get("seats") if isinstance(r.get("seats"), int) else None,
            "resolution": _s(r.get("resolution"), 200), "refundStatus": _s(r.get("refundStatus"), 80),
            # Agent notes only: who wrote them is dropped (agents are people too).
            "notes": [{"at": _s(n.get("at"), 25), "text": _s(n.get("text"), 1000)}
                      for n in _listed(r.get("notes")) if isinstance(n, dict)][:30]}


def _clean_assign(r):
    sid = _s(r.get("serviceId"), 30)
    if not sid or _UNSAFE_ID.search(sid):
        return None
    return {"serviceId": sid, "serviceNo": _s(r.get("serviceNo"), 80), "origin": _s(r.get("origin"), 80),
            "dest": _s(r.get("dest"), 80), "startTime": _s(r.get("startTime"), 8),
            "vehicleNo": _s(r.get("vehicleNo"), 20).upper(), "driver1": _s(r.get("driver1"), 60),
            "driver2": _s(r.get("driver2"), 60), "cro": _s(r.get("cro"), 60),
            "isRunning": bool(r.get("isRunning", True))}


def _clean_service(r):
    sid = _s(r.get("serviceId"), 30)
    if not sid or _UNSAFE_ID.search(sid):
        return None
    out = {"serviceNo": _s(r.get("serviceNo"), 80), "origin": _s(r.get("origin"), 80), "dest": _s(r.get("dest"), 80),
           "startTime": _s(r.get("startTime"), 8), "label": _s(r.get("label"), 120)}
    out = {k: v for k, v in out.items() if v}
    rids = [_s(x, 30) for x in _listed(r.get("routeIds")) if _s(x, 30)]
    if rids:
        # The biggest services carry ~400 via-routes (16 Oct 2026); leave room.
        out["routeIds"] = rids[:1000]
    return sid, out


def _redpro_ids(kind, rows, day):
    """{store: [ids]} of the records a page of these rows reads and may write, each once."""
    ids = {}
    for r in rows:
        if not isinstance(r, dict):
            continue
        if kind == "reviews":
            want = [("rbreviews", (_clean_review(r) or {}).get("id"))]
        elif kind == "complaints":
            want = [("rbcomplaints", (_clean_complaint(r) or {}).get("id"))]
        elif kind == "assignments":
            sid = (_clean_assign(r) or {}).get("serviceId")
            want = [("rbassign", sid and "as-%s-%s" % (sid, day)), ("rbservices", sid)]
        else:
            want = [("rbservices", (_clean_service(r) or (None,))[0])]
        for store, rid in want:
            if rid:
                ids.setdefault(store, {})[rid] = 1
    return {store: list(d) for store, d in ids.items()}


def ingest_redpro(body, now=None):
    """Apply one collector post. Returns counts. Records are written with a
    fresh rev so every device pulls them like any other change."""
    now = now or now_ms()
    kind = (body or {}).get("kind")
    rows = (body or {}).get("rows")
    if kind not in ("reviews", "complaints", "assignments", "services") or not isinstance(rows, list):
        return {"ok": False, "error": "expected {kind: reviews|complaints|assignments|services, rows: [...]}"}
    if len(rows) > _REDPRO_MAX_ROWS:
        return {"ok": False, "error": "too many rows in one post (max %d)" % _REDPRO_MAX_ROWS}
    cap = body.get("capturedAt")
    cap = int(cap) if isinstance(cap, (int, float)) and now - 7 * 86400000 < cap <= now + MAX_FUTURE_SKEW_MS else now
    written = skipped = 0
    day = _ist_day(cap)
    want = _redpro_ids(kind, rows, day)
    with _lock:
        c = db()
        rev = _base_rev(c)
        # What is stored of every record this page can touch, read in one statement for each store and not one for
        # each row: every other writer waits while this page has the lock (_base_rev), and most of a page is unchanged.
        have = {}
        for store, ids in want.items():
            for n in range(0, len(ids), 200):
                part = ids[n:n + 200]
                for rid, raw in c.execute("SELECT id,data FROM records WHERE store=? AND id IN (%s)" % ",".join("?" * len(part)),
                                          [store] + part).fetchall():
                    have[store, rid] = raw

        def get(store, rid):
            try:
                return json.loads(have[store, rid])
            except Exception:
                return None

        def put(store, rec):
            nonlocal rev, written
            rec["updatedAt"] = now
            rec["_by"] = "redpro-collector"
            rec["_org"] = "mahalaxmi"
            rev = _upsert_record(c, store, rec["id"], rec, now, rev)
            have[store, rec["id"]] = _json_text(rec)      # the same record again further down the page
            written += 1

        for r in rows:
            if not isinstance(r, dict):
                skipped += 1
                continue
            if kind == "reviews":
                rec = _clean_review(r)
                if not rec:
                    skipped += 1
                    continue
                old = get("rbreviews", rec["id"])
                rec["firstSeen"] = (old or {}).get("firstSeen") or cap
                if old and all(old.get(k) == rec.get(k) for k in rec if k != "firstSeen"):
                    continue                     # unchanged: no new rev, no re-download on every phone
                put("rbreviews", rec)
            elif kind == "complaints":
                rec = _clean_complaint(r)
                if not rec:
                    skipped += 1
                    continue
                old = get("rbcomplaints", rec["id"])
                rec["firstSeen"] = (old or {}).get("firstSeen") or cap
                if old and all(old.get(k) == rec.get(k) for k in rec if k != "firstSeen"):
                    continue
                put("rbcomplaints", rec)
            elif kind == "assignments":
                a = _clean_assign(r)
                if not a:
                    skipped += 1
                    continue
                rid = "as-%s-%s" % (a["serviceId"], day)
                old = get("rbassign", rid) or {"id": rid, "serviceId": a["serviceId"], "date": day, "obs": []}
                obs = list(old.get("obs") or [])
                cur = {k: a[k] for k in ("vehicleNo", "driver1", "driver2", "cro")}
                last = obs[-1] if obs else None
                # One observation per change, not per snapshot: a day of 30-minute
                # snapshots of an unchanged row stays one entry.
                if not last or any(last.get(k) != v for k, v in cur.items()):
                    obs.append(dict(cur, at=cap))
                    old["obs"] = obs[-48:]
                    old["serviceNo"], old["startTime"] = a["serviceNo"], a["startTime"]
                    put("rbassign", old)
                # The assignment list is also the freshest description of the service.
                svc = get("rbservices", a["serviceId"]) or {"id": a["serviceId"]}
                upd = {"serviceNo": a["serviceNo"], "origin": a["origin"], "dest": a["dest"], "startTime": a["startTime"],
                       # Lets the gate check suggest this service first to the driver of that bus.
                       "lastVehicle": a["vehicleNo"]}
                upd = {k: v for k, v in upd.items() if v and svc.get(k) != v}
                if upd:
                    svc.update(upd)
                    put("rbservices", svc)
            else:
                got = _clean_service(r)
                if not got:
                    skipped += 1
                    continue
                sid, fields = got
                svc = get("rbservices", sid) or {"id": sid}
                if "routeIds" in fields:
                    fields["routeIds"] = sorted(set(svc.get("routeIds") or []) | set(fields["routeIds"]))
                upd = {k: v for k, v in fields.items() if svc.get(k) != v}
                if upd:
                    svc.update(upd)
                    put("rbservices", svc)
        c.commit()
        c.close()
    return {"ok": True, "kind": kind, "written": written, "skipped": skipped, "maxRev": rev}


# ----------------------------- redBus name -> crew ---------------------------
def _norm_name(s):
    """Same key as Trace.normName in trace.js: lower case, letters and digits, single spaces."""
    return re.sub(r"[^a-z0-9]+", " ", str(s or "").lower()).strip()


def _alias_id(name, reg):
    """One answer per typed name per bus. Matches Trace.aliasId; test_rbalias.py checks the two agree."""
    return "al-%s-%s" % (norm_reg(re.sub(r"[^A-Za-z0-9]", "", str(reg or ""))), _norm_name(name).replace(" ", "_"))


def _guard_rbalias(data, actor, old, c):
    """A confirmed match between a driver name typed in redPro and one of our crew. It decides who a
    review is traced to, so: it must name a real crew record (or say the name is nobody, like
    "Staff"), one record per name per bus, never deleted, and every change keeps the one before."""
    if data.get("_deleted"):
        return "a confirmed name cannot be deleted; mark it as someone else or as not a name"
    name, reg = str(data.get("name") or "").strip(), str(data.get("regNo") or "").strip()
    if not _norm_name(name) or not reg or len(name) > 60:
        return "a confirmed name needs the name and the bus"
    if data.get("id") != _alias_id(name, reg):
        return "this name and bus already have their own record"
    if old and (old.get("name") != data.get("name") or old.get("regNo") != data.get("regNo")):
        return "the name and the bus of a confirmed match cannot be changed"
    if data.get("role") not in ("driver", "conductor"):
        return "invalid seat"
    status = data.get("status")
    # Written by a person: whatever Claude decided before is theirs now (history keeps Claude's).
    for k in ("auto", "reason", "evidence"):
        data.pop(k, None)
    if status in ("generic", "unsure"):
        data["crewId"] = None
    elif status == "crew":
        cid = data.get("crewId")
        row = c.execute("SELECT data FROM records WHERE store='drivers' AND id=?", (cid,)).fetchone() if (c and isinstance(cid, str)) else None
        try:
            rec = json.loads(row[0]) if row else None
        except Exception:
            rec = None
        if not rec or rec.get("_deleted"):
            return "that crew member is not in the crew bank"
    else:
        return "invalid status"
    data["decidedBy"] = actor["id"]
    data["decidedAt"] = now_ms()
    if old and (old.get("crewId") != data.get("crewId") or old.get("status") != status):
        hist = list(old.get("history") or [])
        hist.append({k: old.get(k) for k in ("crewId", "status", "decidedBy", "decidedAt", "reason")})
        data["history"] = hist[-20:]
    elif old:
        data["history"] = old.get("history") or []
    return None


# ----------------------------- ITS PNR fallback ----------------------------
try:
    import its_lookup
except Exception:                     # noqa: BLE001 - a missing module costs the fallback, not the server
    its_lookup = None

ITS_BATCH_MAX = 10                    # PNRs per request: ~2 ITS pages each, well inside a 60 s function
ITS_BUDGET_S = 40
ITS_RECHECK_NOT_FOUND_MS = 86400000   # a PNR ITS did not know is asked again after a day, not every time
# Bumped whenever the lookup itself is fixed: "not found" from an older version may have been the bug
# (v1 posted dropdowns empty and crashed ITS's page on every PNR, 16-17 Oct 2026), so those are asked again.
# A found PNR whose driver did not match is asked again: after the office adds a number to the crew
# bank (an hour), or enters the driver's number in ITS (a day). Matched PNRs are never asked again.
ITS_RECHECK_UNMATCHED_MS = {"not-in-crew-bank": 3600000, "number-shared": 3600000, "no-driver-number": 86400000}
ITS_LOOKUP_VERSION = 3   # v3 records WHY a found PNR's driver did not match (matchReason)


def _crew_match(c, phone):
    """(crew record or None, reason). Reason is one of: matched, no-driver-number,
    not-in-crew-bank, number-shared. Exact number, never a name."""
    if not phone:
        return None, "no-driver-number"
    hits = _crew_hits(c, phone)
    if len(hits) == 1:
        return hits[0], "matched"
    return None, ("number-shared" if hits else "not-in-crew-bank")


def _crew_by_phone(c, phone):
    """The crew record whose phone (or alternate phone) is this number. Exact number, never a name."""
    if not phone:
        return None
    hits = _crew_hits(c, phone)
    return hits[0] if len(hits) == 1 else None


def _crew_hits(c, phone):
    hits = []
    for raw, in c.execute("SELECT %s FROM records WHERE store='drivers'" % _no_photos(c)).fetchall():
        try:
            d = json.loads(raw)
        except Exception:
            continue
        if not isinstance(d, dict) or d.get("_deleted"):
            continue
        if phone in (its_lookup.phone10(d.get("phone")), its_lookup.phone10(d.get("altPhone"))):
            hits.append(d)
    # Two crew records with one number is a data problem; naming either would be a guess.
    return hits


def its_lookup_batch(pnrs, actor, session_factory=None, clock=time.monotonic):
    """Look PNRs up in ITS and keep, per PNR, the trip and the crew member the driver's number
    belongs to. The driver's number is kept masked; passenger details are never kept.
    Returns (status, payload)."""
    if its_lookup is None:
        return 501, {"error": "its_lookup.py is missing on the server"}
    if not its_lookup.configured() and session_factory is None:
        return 503, {"error": "ITS lookups are off: set ITS_LOOKUP_USER and ITS_LOOKUP_PASSWORD in Vercel"}
    want = []
    for p in pnrs or []:
        p = str(p).strip()
        if re.fullmatch(r"\d{5,15}", p) and p not in want:
            want.append(p)
    if not want:
        return 400, {"error": "expected {pnrs: [digits, ...]}"}
    want = want[:ITS_BATCH_MAX]
    now = now_ms()
    c = db()
    try:
        todo = []
        for p in want:
            row = c.execute("SELECT data FROM records WHERE store='itslookup' AND id=?", ("it-" + p,)).fetchone()
            old = json.loads(row[0]) if row else None
            # Asked again: anything from an older lookup that did not end in a matched driver.
            if old and old.get("crewId"):
                continue                                        # driver matched: done
            if old and old.get("v", 1) >= ITS_LOOKUP_VERSION:
                wait = ITS_RECHECK_UNMATCHED_MS.get(old.get("matchReason"), ITS_RECHECK_NOT_FOUND_MS)
                if now - (old.get("lookedUpAt") or 0) < wait:
                    continue
            todo.append(p)
    finally:
        c.close()
    done, found, matched, error = [], 0, 0, None
    if todo:
        t0 = clock()
        try:
            sess = (session_factory or its_lookup.Session)()
            for p in todo:
                if clock() - t0 > ITS_BUDGET_S:
                    break
                trip = sess.lookup(p)
                done.append((p, trip))
        except its_lookup.ItsError as e:
            error = str(e)[:200]
        except Exception as e:            # noqa: BLE001 - ITS down or changed: report it, keep what was read
            error = "ITS did not answer as expected: " + str(e)[:160]
    with _lock:
        c = db()
        rev = _base_rev(c)
        for p, trip in done:
            crew, why = _crew_match(c, trip.get("driverPhone")) if trip else (None, "pnr-not-found")
            rec = {"id": "it-" + p, "pnr": p, "found": bool(trip), "lookedUpAt": now, "by": actor["id"], "v": ITS_LOOKUP_VERSION,
                   "_by": "its-lookup", "_org": "mahalaxmi", "updatedAt": now}
            if trip:
                found += 1
                ph = trip.pop("driverPhone", "")
                rec.update(trip)
                rec["driverPhoneMasked"] = ("•••••• " + ph[-4:]) if ph else ""
                rec["crewId"] = crew.get("id") if crew else None
                matched += 1 if crew else 0
            rec["matchReason"] = why
            rev = _upsert_record(c, "itslookup", rec["id"], rec, now, rev)
        c.commit()
        c.close()
    out = {"ok": error is None, "asked": len(want), "lookedUp": len(done), "found": found, "driverMatched": matched,
           "skipped": len(want) - len(todo), "left": len(todo) - len(done)}
    if error:
        out["error"] = error
    return (200 if error is None or done else 502), out


# ----------------------------- Review fault reading -------------------------------------------
# Claude reads each redBus review once and says whose fault the complaint is (review_ai.py). New
# reviews go a chunk at a time; a backlog (the first 4,700) goes as one Message Batch, at half the
# price, collected on a later call. Called by the redPro extension after each review sync and by
# the owner's reviews screen, so it runs without anyone pressing a button.
AI_REVIEW_BATCH_MIN = int(os.environ.get("AI_REVIEW_BATCH_MIN", "120"))   # backlog size that goes as a batch
AI_REVIEW_BATCH_MAX = 6000
AI_REVIEW_DAILY_CALLS = int(os.environ.get("AI_REVIEW_DAILY_CALLS", "200"))  # direct calls a day (15 reviews each)
_ANTHROPIC = "https://api.anthropic.com/v1"


def _anthropic(method, path, payload=None, timeout=50):
    req = urllib.request.Request(_ANTHROPIC + path, method=method,
                                 data=json.dumps(payload).encode() if payload is not None else None,
                                 headers={"content-type": "application/json", "x-api-key": ANTHROPIC_API_KEY,
                                          "anthropic-version": "2023-06-01"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        raw = resp.read().decode("utf-8", "replace")
    return raw if path.endswith("/results") else json.loads(raw)


def _ai_day_count(c, bump=0):
    key = "reviews:%s" % datetime.utcnow().strftime("%Y-%m-%d")
    row = c.execute("SELECT n FROM aiusage WHERE k=?", (key,)).fetchone()
    n = int(row[0]) if row else 0
    if bump:
        c.execute("INSERT INTO aiusage(k,n) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET n=excluded.n", (key, n + bump))
    return n


def _store_rows(c, store, where="", args=(), photos=True):
    """The live records of `store`, {id: record}. `where`, with its `args`, is SQL for which of them to read; without
    `photos` they come as _no_photos has them."""
    out = {}
    for rid, raw in c.execute("SELECT id, %s FROM records WHERE store=?%s" % (
            "data" if photos else _no_photos(c), " AND (%s)" % where if where else ""), (store,) + tuple(args)).fetchall():
        try:
            d = json.loads(raw)
        except Exception:
            continue
        if isinstance(d, dict) and not d.get("_deleted"):
            out[rid] = d
    return out


def _store_row(c, store, rid):
    """One record of `store` by id, kept to the rule _store_rows keeps: None when it is not there,
    is deleted, or is not a JSON object. An id that is no text names none: it comes out of a record, and may be anything."""
    row = c.execute("SELECT data FROM records WHERE store=? AND id=?", (store, rid)).fetchone() if isinstance(rid, str) else None
    try:
        d = json.loads(row[0]) if row else None
    except Exception:                       # as _store_rows: a row that will not load is not a record
        return None
    return d if isinstance(d, dict) and not d.get("_deleted") else None


# ---- A job with nothing to do reads next to nothing -------------------------------------------------------------
# The redPro extension asks the jobs below every ten minutes, and each read its lists whole to find that nothing in them
# had changed: 100 MB a round, 14 GB a day, of the 250 GB a month the database's plan allows all its apps together. (Read
# off pg_stat_statements on 23 December 2026: 32 lists and 196,746 rows, round after round.) So a run that finds nothing
# to do leaves a note of its answer and of what the answer hung on, and while that stands, the next run gives the same
# answer without reading a list. The notes are in `sys`, which no device is sent, since a container seldom lives as long
# as ten minutes. They hold counts and never a record.
_IDLE_MS = 24 * 3600000                 # and after a day a job looks for itself, whatever its note says
_DEPLOYMENT = os.environ.get("VERCEL_DEPLOYMENT_ID") or _secrets.token_hex(8)     # other code may answer differently


def _idle_key(c, stores, *more):
    """What a job's answer hangs on, as text: how many records each of `stores` holds and the highest rev among them (a
    record that changes takes a new one, higher than all), `more`, and this deployment. Ask before reading the lists: a
    change that lands while they are read then makes the next run look, and is not missed."""
    now = c.execute("SELECT store, COUNT(*), MAX(rev) FROM records WHERE store IN (%s) GROUP BY store"
                    % ",".join("?" * len(stores)), stores).fetchall()
    return json.dumps([_DEPLOYMENT, more, sorted(list(r) for r in now)])


def _idle_answer(c, job, key):
    """What `job` answered when it last found nothing to do, if `key` is still what it was then; else None."""
    row = c.execute("SELECT v FROM sys WHERE k=?", ("idle:" + job,)).fetchone()
    try:
        note = json.loads(row[0])
        return note["answer"] if note["key"] == key and 0 <= now_ms() - note["at"] < _IDLE_MS else None
    except Exception:                   # no note, or one that cannot be read: the job looks for itself
        return None


def _idle_keep(job, key, answer):
    """Leave the note. Only for a run that had nothing to do: one that was paused, out of calls for the day or not
    answered has to look again. A database that takes no writes costs the note, not the answer."""
    try:
        with _lock:
            c = db()
            try:
                c.execute("INSERT INTO sys(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v",
                          ("idle:" + job, json.dumps({"key": key, "at": now_ms(), "answer": answer})))
                c.commit()
            finally:
                c.close()
    except Exception as e:
        print("the %s job could not note that it had nothing to do: %s" % (job, type(e).__name__))


def _save_readings(c, reviews_by_id, readings, model):
    rev = _base_rev(c)
    now = now_ms()
    for rid, reading in readings.items():
        rv = reviews_by_id.get(rid)
        if rv:
            rec = review_ai.record_for(rv, reading, model, now)
            rev = _upsert_record(c, "rbreviewai", rec["id"], rec, now, rev)
    return len(readings)


def review_ai_diag(call=None):
    """The errors Anthropic gave for the last batch: for finding out why it failed. No review text."""
    call = call or _anthropic
    with _lock:
        c = db()
        try:
            meta = _store_rows(c, "aimeta").get("rv-batch") or {}
        finally:
            c.close()
    bid = meta.get("batchId") or meta.get("lastBatch")
    # Counts only, no text: how the readings split by whose fault.
    with _lock:
        c = db()
        try:
            got = list(_store_rows(c, "rbreviewai").values())
        finally:
            c.close()
    summary = {"read": len(got), "noComplaint": sum(1 for a in got if not a.get("faults")), "safety": sum(1 for a in got if a.get("safety")),
               "crewFault": sum(1 for a in got if set(a.get("faults") or []) & {"driver", "conductor", "crew"}),
               "notCrew": sum(1 for a in got if a.get("faults") and not set(a["faults"]) & {"driver", "conductor", "crew"})}
    for a in got:
        for f in a.get("faults") or []:
            summary["f_" + f] = summary.get("f_" + f, 0) + 1
    if not bid:
        return 200, {"ok": True, "batch": None, "summary": summary}
    st = call("GET", "/messages/batches/" + bid, None)
    out = {"ok": True, "batch": bid, "status": st.get("processing_status"), "counts": st.get("request_counts"),
           "lastError": meta.get("lastError"), "pauseUntil": meta.get("pauseUntil"), "errors": [], "summary": summary}
    if st.get("processing_status") == "ended":
        for line in (call("GET", "/messages/batches/%s/results" % bid, None) or "").splitlines()[:400]:
            try:
                res = (json.loads(line).get("result") or {})
            except Exception:
                continue
            if res.get("type") != "succeeded" and len(out["errors"]) < 3:
                out["errors"].append(json.dumps(res.get("error") or res)[:400])
    return 200, out


def review_ai_retry():
    """Clear a pause, so the next tick sends the backlog again (after a fix ships)."""
    with _lock:
        c = db()
        try:
            meta = _store_rows(c, "aimeta").get("rv-batch") or {"id": "rv-batch"}
            if meta.get("batchId"):
                return 409, {"error": "a batch is still open"}
            rev = _base_rev(c)
            _upsert_record(c, "aimeta", "rv-batch", dict(meta, pauseUntil=None), now_ms(), rev)
            c.commit()
        finally:
            c.close()
    return 200, {"ok": True}


def review_ai_tick(call=None):
    """One step of the job. Returns (status, body). `call(method, path, payload)` is the API (tests
    pass a fake)."""
    if not ANTHROPIC_API_KEY and call is None:
        return 501, {"error": "AI not configured on server (ANTHROPIC_API_KEY)"}
    call = call or _anthropic
    out = {"ok": True, "classified": 0, "batch": None}
    with _lock:
        c = db()
        try:
            seen = _idle_key(c, ("rbreviews", "rbreviewai", "aimeta"))
            idle = _idle_answer(c, "reviews", seen)
            if idle:
                return 200, idle
            reviews = _store_rows(c, "rbreviews")
            readings = _store_rows(c, "rbreviewai")
            meta = _store_rows(c, "aimeta").get("rv-batch")
        finally:
            c.close()

    # 1. An open batch: collect it once Anthropic has finished.
    in_batch = set()
    if meta and meta.get("batchId"):
        st = call("GET", "/messages/batches/" + meta["batchId"], None)
        if st.get("processing_status") == "ended":
            text = call("GET", "/messages/batches/%s/results" % meta["batchId"], None)
            got, ok_n, bad_n, first_err = {}, 0, 0, None
            for line in (text or "").splitlines():
                try:
                    row = json.loads(line)
                except Exception:
                    continue
                ids = (meta.get("chunks") or {}).get(row.get("custom_id")) or []
                res = row.get("result") or {}
                if res.get("type") != "succeeded":
                    bad_n += 1
                    if first_err is None:
                        err = (res.get("error") or {})
                        err = err.get("error") or err          # {"type": "error", "error": {type, message}}
                        first_err = ("%s: %s" % (err.get("type") or res.get("type"), err.get("message") or ""))[:300]
                    continue
                ok_n += 1
                chunk = [reviews[i] for i in ids if i in reviews]
                # Only a reading of the text that was sent: a review edited since is asked again.
                hashes = (meta.get("hashes") or {})
                chunk = [r for r in chunk if hashes.get(r["id"]) == review_ai.content_hash(r)]
                got.update(review_ai.parse_message(res.get("message"), chunk))
            with _lock:
                c = db()
                try:
                    out["classified"] += _save_readings(c, reviews, got, meta.get("model") or AI_MODEL)
                    rev = _base_rev(c)
                    # A batch that mostly failed is never sent again by itself: the job pauses and says why.
                    failed = bad_n and bad_n >= ok_n
                    _upsert_record(c, "aimeta", "rv-batch", {"id": "rv-batch", "batchId": None, "lastBatch": meta["batchId"],
                                                             "lastCollected": len(got), "lastOk": ok_n, "lastFailed": bad_n,
                                                             "lastError": first_err, "at": now_ms(),
                                                             "pauseUntil": now_ms() + 6 * 3600000 if failed else None}, now_ms(), rev)
                    c.commit()
                finally:
                    c.close()
            readings = dict(readings, **{"ai-" + k: {"v": review_ai.PROMPT_V, "h": review_ai.content_hash(reviews[k])} for k in got})
            out["batch"] = {"collected": len(got), "id": meta["batchId"], "ok": ok_n, "failed": bad_n, "error": first_err}
            meta = {"pauseUntil": now_ms() + 6 * 3600000 if (bad_n and bad_n >= ok_n) else None, "lastError": first_err}
        else:
            in_batch = {i for ids in (meta.get("chunks") or {}).values() for i in ids}
            out["batch"] = {"id": meta["batchId"], "status": st.get("processing_status"),
                            "counts": st.get("request_counts"), "reviews": len(in_batch)}

    todo = review_ai.pending(list(reviews.values()), readings, skip=in_batch)
    paused = bool(meta and meta.get("pauseUntil") and meta["pauseUntil"] > now_ms())
    if paused:
        # The last batch failed: no new batch and no direct calls until the pause ends (or a fix ships
        # and the owner clears it with {"retry": true}).
        out.update(paused=True, error=meta.get("lastError"), pending=len(todo))
        return 200, out

    # 2. A backlog and no batch open: send it all as one batch.
    if len(todo) >= AI_REVIEW_BATCH_MIN and not in_batch:
        todo = todo[:AI_REVIEW_BATCH_MAX]
        parts = review_ai.chunks(todo)
        reqs = [{"custom_id": "c%d" % n, "params": review_ai.params_for(ch, AI_MODEL)} for n, ch in enumerate(parts)]
        b = call("POST", "/messages/batches", {"requests": reqs})
        with _lock:
            c = db()
            try:
                rev = _base_rev(c)
                _upsert_record(c, "aimeta", "rv-batch", {
                    "id": "rv-batch", "batchId": b.get("id"), "model": AI_MODEL, "at": now_ms(),
                    "chunks": {"c%d" % n: [r["id"] for r in ch] for n, ch in enumerate(parts)},
                    "hashes": {r["id"]: review_ai.content_hash(r) for r in todo}}, now_ms(), rev)
                c.commit()
            finally:
                c.close()
        out["batch"] = {"id": b.get("id"), "status": b.get("processing_status"), "reviews": len(todo), "started": True}
        out["pending"] = 0
        return 200, out

    # 3. A few new reviews: read one chunk now.
    nothing = not todo and not out["batch"]          # nothing to read, and no batch to come back for
    if todo:
        with _lock:
            c = db()
            try:
                if _ai_day_count(c) >= AI_REVIEW_DAILY_CALLS:
                    out["limited"] = True
                else:
                    _ai_day_count(c, bump=1)
                    c.commit()
            finally:
                c.close()
        if not out.get("limited"):
            chunk = todo[:review_ai.CHUNK]
            msg = call("POST", "/messages", review_ai.params_for(chunk, AI_MODEL))
            got = review_ai.parse_message(msg, chunk)
            with _lock:
                c = db()
                try:
                    out["classified"] += _save_readings(c, reviews, got, AI_MODEL)
                    c.commit()
                finally:
                    c.close()
            todo = todo[len(chunk):] if got else todo
    out["pending"] = len(todo)
    out["done"] = sum(1 for r in reviews.values() if review_ai.has_text(r)) - len(todo) - len(in_batch)
    if nothing:
        _idle_keep("reviews", seen, out)
    return 200, out


# ----------------------------- redBus name matching ---------------------------------------------
# Claude reads each unconfirmed typed name against the crew bank and the duty log (name_ai.py). A
# strong match is confirmed by itself (the owner's decision, 18 Oct 2026); the rest are suggestions
# on the Confirm redBus names screen. A name a person has decided is never touched.
AI_NAMES_DAILY_CALLS = int(os.environ.get("AI_NAMES_DAILY_CALLS", "60"))


def names_ai_tick(call=None):
    if not ANTHROPIC_API_KEY and call is None:
        return 501, {"error": "AI not configured on server (ANTHROPIC_API_KEY)"}
    call = call or _anthropic
    with _lock:
        c = db()
        try:
            seen = _idle_key(c, ("rbassign", "rbalias", "rbaliasai", "drivers", "buses", "dutylog"))
            idle = _idle_answer(c, "names", seen)
            if idle:
                return 200, idle
            assign = list(_store_rows(c, "rbassign").values())
            aliases = _store_rows(c, "rbalias")
            answers = _store_rows(c, "rbaliasai")
            crew = [d for d in _store_rows(c, "drivers", photos=False).values() if (d.get("status") or "active") == "active"]
            ctx = crew_trace.Context([], [], [], list(_store_rows(c, "buses").values()),
                                     list(_store_rows(c, "dutylog").values()), [], [])
        finally:
            c.close()
    todo = []
    for pid, pair in name_ai.pairs_from(assign).items():
        if pid in aliases:
            continue
        cands, nights = name_ai.evidence(pair, ctx, crew)
        eh = name_ai.evidence_hash(pair, cands, nights)
        old = answers.get(pid)
        # Asked again when the evidence changes (more nights, a new duty-log entry) or the prompt does.
        if old and old.get("v") == name_ai.PROMPT_V and old.get("eh") == eh:
            continue
        todo.append({"pair": pair, "cands": cands, "nights": nights, "eh": eh})
    todo.sort(key=lambda it: -it["nights"])
    out = {"ok": True, "asked": 0, "confirmed": 0, "generic": 0, "suggested": 0}
    nothing = not todo
    if todo:
        key = "names:%s" % datetime.utcnow().strftime("%Y-%m-%d")
        with _lock:
            c = db()
            try:
                row = c.execute("SELECT n FROM aiusage WHERE k=?", (key,)).fetchone()
                n = int(row[0]) if row else 0
                if n >= AI_NAMES_DAILY_CALLS:
                    out["limited"] = True
                else:
                    c.execute("INSERT INTO aiusage(k,n) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET n=excluded.n", (key, n + 1))
                    c.commit()
            finally:
                c.close()
    if todo and not out.get("limited"):
        items = todo[:name_ai.CHUNK]
        got = name_ai.parse_message(call("POST", "/messages", name_ai.params_for(items, AI_MODEL)), items)
        now = now_ms()
        with _lock:
            c = db()
            try:
                rev = _base_rev(c)
                for it in items:
                    a = got.get(it["pair"]["id"])
                    if not a:
                        continue
                    out["asked"] += 1
                    pid = it["pair"]["id"]
                    on = next((x["onBus"] for x in it["cands"] if x["crewId"] == a["pick"]), 0)
                    rev = _upsert_record(c, "rbaliasai", pid, dict(a, id=pid, v=name_ai.PROMPT_V, eh=it["eh"], at=now,
                                                                   model=AI_MODEL, nights=it["nights"], onBus=on), now, rev)
                    verdict = name_ai.decide(a, it["cands"], it["nights"])
                    exists = c.execute("SELECT 1 FROM records WHERE store='rbalias' AND id=?", (pid,)).fetchone()
                    if verdict and not exists:
                        p = it["pair"]
                        rev = _upsert_record(c, "rbalias", pid, {
                            "id": pid, "name": p["name"], "regNo": p["regNo"], "role": p["role"], "status": verdict,
                            "crewId": a["pick"] if verdict == "crew" else None, "decidedBy": "claude", "decidedAt": now,
                            "auto": True, "reason": a["reason"], "evidence": {"nights": it["nights"], "onBus": on}}, now, rev)
                        out["confirmed" if verdict == "crew" else "generic"] += 1
                    else:
                        out["suggested"] += 1
                c.commit()
            finally:
                c.close()
        todo = todo[len(items):]
    out["pending"] = len(todo)
    if nothing:
        _idle_keep("names", seen, out)
    return 200, out


# ----------------------------- Gate check photos -----------------------------------------------
# Claude looks at each submitted gate check's AC, blanket and cabin photos (gate_ai.py) and says
# whether each shows what it must; the code flags a photo used twice. The office sees the flags; no
# check is held or released because of them. Run by the redPro extension's 10-minute tick and by
# the office's gate screens.
AI_GATE_DAYS = 7
AI_GATE_PER_CALL = 2                  # checks per request: ~3 images each, well inside 60 s
AI_GATE_DAILY_CALLS = int(os.environ.get("AI_GATE_DAILY_CALLS", "300"))


def gate_ai_tick(call=None):
    if not ANTHROPIC_API_KEY and call is None:
        return 501, {"error": "AI not configured on server (ANTHROPIC_API_KEY)"}
    call = call or _anthropic
    with _lock:
        c = db()
        try:
            seen = _idle_key(c, ("gatechecks", "gateai"))
            idle = _idle_answer(c, "gate", seen)
            if idle:
                return 200, idle
            checks = list(_store_rows(c, "gatechecks").values())
            readings = _store_rows(c, "gateai")
        finally:
            c.close()
    # Every photo ever used, earliest first: a photo seen again later is a repeat.
    earlier = {}
    for ch in sorted(checks, key=lambda x: x.get("startedAt") or 0):
        for k, p in gate_ai.photos_of(ch).items():
            earlier.setdefault(p, (ch.get("id"), k))
    since = now_ms() - AI_GATE_DAYS * 86400000
    todo = []
    for ch in checks:
        if not gate_ai.is_submitted(ch) or (ch.get("startedAt") or 0) < since:
            continue
        photos = gate_ai.photos_of(ch)
        if not photos:
            continue
        old = readings.get("ga-" + ch["id"])
        if old and old.get("v") == gate_ai.PROMPT_V and old.get("h") == gate_ai.photos_hash(photos):
            continue
        todo.append(ch)
    todo.sort(key=lambda x: -(x.get("startedAt") or 0))
    out = {"ok": True, "checked": 0, "flagged": 0}
    for ch in todo[:AI_GATE_PER_CALL]:
        with _lock:
            c = db()
            try:
                key = "gate:%s" % datetime.utcnow().strftime("%Y-%m-%d")
                row = c.execute("SELECT n FROM aiusage WHERE k=?", (key,)).fetchone()
                n = int(row[0]) if row else 0
                if n >= AI_GATE_DAILY_CALLS:
                    out["limited"] = True
                    break
                c.execute("INSERT INTO aiusage(k,n) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET n=excluded.n", (key, n + 1))
                c.commit()
            finally:
                c.close()
        try:
            params, keys = gate_ai.params_for(ch, AI_MODEL)
        except photo_store.NoAnswer:
            continue                      # the photo store did not answer: asked again next time
        err = None
        try:
            items = gate_ai.parse_message(call("POST", "/messages", params), keys) if params else {}
        except urllib.error.HTTPError as e:
            if e.code != 400:
                raise
            # Claude could not open a photo (a broken link): say so once, not every ten minutes.
            items, err = {}, "photos could not be opened"
        if params and not err and len(items) < len(keys):
            continue                      # an incomplete answer is asked again next time
        dup = gate_ai.duplicates(ch, earlier)
        rec = {"id": "ga-" + ch["id"], "check": ch["id"], "busId": ch.get("busId"), "v": gate_ai.PROMPT_V,
               "h": gate_ai.photos_hash(gate_ai.photos_of(ch)), "items": items, "dup": dup, "error": err, "model": AI_MODEL, "at": now_ms()}
        with _lock:
            c = db()
            try:
                rev = _base_rev(c)
                _upsert_record(c, "gateai", rec["id"], rec, now_ms(), rev)
                c.commit()
            finally:
                c.close()
        out["checked"] += 1
        if dup or any(v["verdict"] != "ok" for v in items.values()):
            out["flagged"] += 1
    out["pending"] = max(0, len(todo) - out["checked"])
    if not todo:
        _idle_keep("gate", seen, out)
    return 200, out


# ----------------------------- Supplier bills ---------------------------------------------------
# Claude reads a photographed bill (bill_ai.py); the code checks its arithmetic; the store person
# reviews the pre-filled purchase form and saves. Nothing is stored here: the bill is saved by the
# app, as before, with the photo.
AI_BILL_DAILY = int(os.environ.get("AI_BILL_DAILY", "60"))     # bills read per person per day


def read_bill(actor, photo, call=None):
    if not ANTHROPIC_API_KEY and call is None:
        return 501, {"error": "AI not configured on server (ANTHROPIC_API_KEY)"}
    if actor.get("role") not in ("owner", "supervisor", "store"):
        return 403, {"error": "forbidden"}
    try:
        image = gate_ai.image_block(photo)
    except photo_store.NoAnswer:
        return 502, {"error": "the photo store did not answer"}
    if not image or len(photo) > 7_000_000:
        return 400, {"error": "send the bill photo as a link or a JPEG/PNG data URL under 5 MB"}
    key = "bill:%s:%s" % (actor["id"], datetime.utcnow().strftime("%Y-%m-%d"))
    with _lock:
        c = db()
        try:
            row = c.execute("SELECT n FROM aiusage WHERE k=?", (key,)).fetchone()
            n = int(row[0]) if row else 0
            if n >= AI_BILL_DAILY:
                return 429, {"error": "daily bill-reading limit reached"}
            c.execute("INSERT INTO aiusage(k,n) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET n=excluded.n", (key, n + 1))
            c.commit()
        finally:
            c.close()
    try:
        bill = bill_ai.parse_message((call or _anthropic)("POST", "/messages", bill_ai.params_for(image, AI_MODEL)))
    except urllib.error.HTTPError as e:
        if e.code == 400:
            return 422, {"error": "Claude could not open the photo"}
        raise
    if not bill:
        return 422, {"error": "Claude could not read a bill in this photo"}
    return 200, {"ok": True, "bill": bill, "checks": bill_ai.checks(bill), "model": AI_MODEL}


# ----------------------------- Returned old parts -----------------------------------------------
# Claude looks at each returned part's photo (core_ai.py), told which part it should be; the code
# flags a photo used twice and a claim the photo contradicts. Office-only; nothing is decided by it.
AI_CORE_DAYS = 30
AI_CORE_PER_CALL = 3
AI_CORE_DAILY_CALLS = int(os.environ.get("AI_CORE_DAILY_CALLS", "300"))


def core_ai_tick(call=None):
    if not ANTHROPIC_API_KEY and call is None:
        return 501, {"error": "AI not configured on server (ANTHROPIC_API_KEY)"}
    call = call or _anthropic
    with _lock:
        c = db()
        try:
            seen = _idle_key(c, ("jobcards", "coreai"))
            idle = _idle_answer(c, "core", seen)
            if idle:
                return 200, idle
            # core_ai.returns_of is the rule. The SQL leaves out the cards no part was returned on, which is most of them.
            jobs = list(_store_rows(c, "jobcards", _find(c) + "(replace(data, ?, ''), ?)>0",
                                    ('"coreReturns": []', '"coreReturns"')).values())
            parts = _store_rows(c, "parts")
            readings = _store_rows(c, "coreai")
        finally:
            c.close()
    every = core_ai.returns_of(jobs, 0)
    first_use = {}
    for j, cr in sorted(every, key=lambda x: x[1].get("at") or 0):
        first_use.setdefault(cr["photo"], cr["id"])
    todo = []
    for j, cr in core_ai.returns_of(jobs, now_ms() - AI_CORE_DAYS * 86400000):
        old = readings.get("ca-" + cr["id"])
        if old and old.get("v") == core_ai.PROMPT_V and old.get("h") == core_ai.photo_hash(cr):
            continue
        todo.append((j, cr))
    out = {"ok": True, "checked": 0, "flagged": 0}
    for j, cr in todo[:AI_CORE_PER_CALL]:
        with _lock:
            c = db()
            try:
                key = "core:%s" % datetime.utcnow().strftime("%Y-%m-%d")
                row = c.execute("SELECT n FROM aiusage WHERE k=?", (key,)).fetchone()
                n = int(row[0]) if row else 0
                if n >= AI_CORE_DAILY_CALLS:
                    out["limited"] = True
                    break
                c.execute("INSERT INTO aiusage(k,n) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET n=excluded.n", (key, n + 1))
                c.commit()
            finally:
                c.close()
        part = parts.get(cr.get("partId") or "")
        try:
            image = gate_ai.image_block(cr["photo"])
        except photo_store.NoAnswer:
            continue                      # the photo store did not answer: asked again next time
        reading, err = None, None
        if image:
            try:
                reading = core_ai.parse_message(call("POST", "/messages", core_ai.params_for(
                    image, core_ai.describe_part(part, cr), core_ai.CLAIM.get(cr.get("condition"), "not said"), AI_MODEL)))
            except urllib.error.HTTPError as e:
                if e.code != 400:
                    raise
                err = "photo could not be opened"
            if reading is None and not err:
                continue                  # no answer through the tool: asked again next time
        else:
            err = "photo is not a link Claude can open"
        dup = first_use.get(cr["photo"]) not in (None, cr["id"])
        rec = dict(reading or {}, id="ca-" + cr["id"], cr=cr["id"], job=j.get("id"), partId=cr.get("partId") or "",
                   by=cr.get("by"), claimed=cr.get("condition") or "", dupOf=first_use.get(cr["photo"]) if dup else None,
                   flags=core_ai.flags(reading, cr.get("condition"), dup), error=err, v=core_ai.PROMPT_V,
                   h=core_ai.photo_hash(cr), model=AI_MODEL, at=now_ms())
        with _lock:
            c = db()
            try:
                rev = _base_rev(c)
                _upsert_record(c, "coreai", rec["id"], rec, now_ms(), rev)
                c.commit()
            finally:
                c.close()
        out["checked"] += 1
        out["flagged"] += 1 if rec["flags"] else 0
    out["pending"] = max(0, len(todo) - out["checked"])
    if not todo:
        _idle_keep("core", seen, out)
    return 200, out


# ----------------------------- Driver reports -> draft job cards --------------------------------
# Claude reads each new open driver report with the bus's recent repairs (report_ai.py) and drafts
# the job card. Office phones only; the supervisor opens the card pre-filled and decides.
AI_REPORT_DAYS = 14
AI_REPORT_PER_CALL = 3
AI_REPORT_DAILY_CALLS = int(os.environ.get("AI_REPORT_DAILY_CALLS", "300"))


def report_ai_tick(call=None):
    if not ANTHROPIC_API_KEY and call is None:
        return 501, {"error": "AI not configured on server (ANTHROPIC_API_KEY)"}
    call = call or _anthropic
    with _lock:
        c = db()
        try:
            seen = _idle_key(c, ("driverreports", "reportai"))
            idle = _idle_answer(c, "reports", seen)
            if idle:
                return 200, idle
            reports = list(_store_rows(c, "driverreports").values())
            readings = _store_rows(c, "reportai")
        finally:
            c.close()
    since = now_ms() - AI_REPORT_DAYS * 86400000
    todo = []
    for r in reports:
        if not report_ai.needs_reading(r) or (r.get("at") or 0) < since:
            continue
        old = readings.get("ra-" + r["id"])
        if old and old.get("v") == report_ai.PROMPT_V and old.get("h") == report_ai.report_hash(r):
            continue
        todo.append(r)
    todo.sort(key=lambda r: -(r.get("at") or 0))
    out = {"ok": True, "drafted": 0, "unsafe": 0}
    if not todo:
        out["pending"] = 0
        _idle_keep("reports", seen, out)
        return 200, out
    with _lock:
        c = db()
        try:
            buses = _store_rows(c, "buses")
            jobs = list(_store_rows(c, "jobcards", photos=False).values())
        finally:
            c.close()
    for r in todo[:AI_REPORT_PER_CALL]:
        with _lock:
            c = db()
            try:
                key = "report:%s" % datetime.utcnow().strftime("%Y-%m-%d")
                row = c.execute("SELECT n FROM aiusage WHERE k=?", (key,)).fetchone()
                n = int(row[0]) if row else 0
                if n >= AI_REPORT_DAILY_CALLS:
                    out["limited"] = True
                    break
                c.execute("INSERT INTO aiusage(k,n) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET n=excluded.n", (key, n + 1))
                c.commit()
            finally:
                c.close()
        bus = buses.get(r.get("busId") or "")
        try:
            image = gate_ai.image_block(r.get("photo")) if r.get("photo") else None
        except photo_store.NoAnswer:
            image = None                  # the photo store did not answer: read by its words alone, as without a photo
        params = report_ai.params_for(r, bus, report_ai.history(bus, jobs, now_ms()), image, AI_MODEL)
        try:
            draft = report_ai.parse_message(call("POST", "/messages", params))
        except urllib.error.HTTPError as e:
            if e.code != 400 or not image:
                raise
            # The photo could not be opened: draft from the words alone.
            draft = report_ai.parse_message(call("POST", "/messages", report_ai.params_for(
                r, bus, report_ai.history(bus, jobs, now_ms()), None, AI_MODEL)))
        if not draft:
            continue                      # no answer through the tool: asked again next time
        rec = dict(draft, id="ra-" + r["id"], report=r["id"], busId=r.get("busId"), v=report_ai.PROMPT_V,
                   h=report_ai.report_hash(r), model=AI_MODEL, at=now_ms())
        with _lock:
            c = db()
            try:
                rev = _base_rev(c)
                # As both stand now, and before anybody else reads or writes them: one report gives one alert, though two
                # servers read it at once, and none when it got its tick or was taken back while Claude read it.
                was = _store_row(c, "reportai", rec["id"]) or {}
                now_r = _store_rows(c, "driverreports", "id=?", (r["id"],), photos=False).get(r["id"]) or {}
                _upsert_record(c, "reportai", rec["id"], rec, now_ms(), rev)
                c.commit()
            finally:
                c.close()
        out["drafted"] += 1
        if draft["unsafe"]:
            out["unsafe"] += 1
            # The people who decide hear about an unsafe bus now, not at their next look: the reporter too, whose own
            # words did not say so.
            if now_r.get("status") == "open" and not now_r.get("unsafe") and not was.get("unsafe"):
                _alert("maybeUnsafe", now_r)
    out["pending"] = max(0, len(todo) - out["drafted"])
    return 200, out


# ----------------------------- Weekly coaching notes --------------------------------------------
AI_COACH_PER_CALL = 4
AI_COACH_DAILY_CALLS = int(os.environ.get("AI_COACH_DAILY_CALLS", "400"))
COACH_DECIDERS = ("owner", "supervisor", "crewmanager")


def _gps_between(c, frm, to):
    """SQL, and its arguments, for the GPS events of [frm, to), out of the hundreds of thousands there are.

    Whoever reads them compares `at` again: that is the rule, and the SQL only leaves out what cannot meet it. It looks at
    the first `at` in the text of a record, and ingest_gps, the only one who writes these, puts one there: a whole number,
    of 13 digits from 2001 to 2286, and those compare as text as they do as numbers. A record without one in the server's
    own spelling is read. `updatedAt` is no help: it is the server's clock, and `at` is the tracker's."""
    at = '{0}(data, \'"at": \')'.format(_find(c))
    return "({0}=0 OR substr(data, {0}+6, 13) BETWEEN ? AND ?)".format(at), (str(frm), str(to - 1))


def coach_ai_tick(call=None):
    """Draft this week's note for crew who have something in last week's facts, a few per call."""
    if not ANTHROPIC_API_KEY and call is None:
        return 501, {"error": "AI not configured on server (ANTHROPIC_API_KEY)"}
    call = call or _anthropic
    week, frm, to = coach_ai.week_of(now_ms())
    with _lock:
        c = db()
        try:
            during, args = _gps_between(c, frm, to)
            seen = _idle_key(c, _CREW_RV_STORES + ("drivers", "coachai", "incidents", "driverreports"), week, list(c.execute(
                "SELECT COUNT(*), MAX(rev) FROM records WHERE store='gpsevents' AND " + during, args).fetchone()))
            idle = _idle_answer(c, "coaching", seen)
            if idle:
                return 200, idle
            ix, ctx = _crew_review_index(c)
            crew = [d for d in _store_rows(c, "drivers", photos=False).values() if (d.get("status") or "active") == "active"]
            notes = _store_rows(c, "coachai", "id LIKE ?", ("co-%s-%%" % week,))
            incidents = list(_store_rows(c, "incidents").values())
            gps = [e for e in _store_rows(c, "gpsevents", during, args).values() if frm <= (e.get("at") or 0) < to]
            gates = list(_store_rows(c, "gatechecks", photos=False).values())
            reports = list(_store_rows(c, "driverreports", photos=False).values())
        finally:
            c.close()
    todo, quiet = [], 0
    for d in sorted(crew, key=lambda x: str(x.get("name") or "")):
        nid = "co-%s-%s" % (week, d["id"])
        if nid in notes:
            continue
        f = coach_ai.facts_for(d, frm, to, ix.get(d["id"]), incidents, gps, gates, reports, ctx)
        if coach_ai.has_something(f):
            todo.append((d, f, nid))
        else:
            quiet += 1
    out = {"ok": True, "week": week, "drafted": 0}
    for d, f, nid in todo[:AI_COACH_PER_CALL]:
        with _lock:
            c = db()
            try:
                key = "coach:%s" % datetime.utcnow().strftime("%Y-%m-%d")
                row = c.execute("SELECT n FROM aiusage WHERE k=?", (key,)).fetchone()
                n = int(row[0]) if row else 0
                if n >= AI_COACH_DAILY_CALLS:
                    out["limited"] = True
                    break
                c.execute("INSERT INTO aiusage(k,n) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET n=excluded.n", (key, n + 1))
                c.commit()
            finally:
                c.close()
        msg = call("POST", "/messages", coach_ai.params_for(d, f, AI_MODEL))
        note = coach_ai.parse_message(msg)
        if not note:
            # Why it could not be read (no text): asked again next time.
            out.setdefault("unread", []).append({"stop": (msg or {}).get("stop_reason"),
                                                 "blocks": [b.get("type") for b in (msg or {}).get("content") or []]})
            continue
        rec = dict(note, id=nid, week=week, crewId=d["id"], role=f["role"], facts=f, status="draft",
                   model=AI_MODEL, at=now_ms())
        with _lock:
            c = db()
            try:
                rev = _base_rev(c)
                _upsert_record(c, "coachai", nid, rec, now_ms(), rev)
                c.commit()
            finally:
                c.close()
        out["drafted"] += 1
    out["pending"] = max(0, len(todo) - out["drafted"])
    out["nothingToSay"] = quiet
    if not todo:
        _idle_keep("coaching", seen, out)
    return 200, out


def coach_decide(actor, b):
    """Approve (as written or edited) or skip a draft. Only an approved note reaches the crew member."""
    if actor.get("role") not in COACH_DECIDERS:
        return 403, {"error": "forbidden"}
    nid, decision = str((b or {}).get("id") or ""), (b or {}).get("decision")
    if decision not in ("approve", "skip"):
        return 400, {"error": "decision must be approve or skip"}
    with _lock:
        c = db()
        try:
            note = _store_rows(c, "coachai").get(nid)
            if not note:
                return 404, {"error": "no such note"}
            if decision == "approve":
                edit = _asked(b or {}, "hi", dict)
                hi = {k: (str(edit.get(k)).strip()[:200] if str(edit.get(k) or "").strip() else note["hi"][k]) for k in ("good", "fix", "tip")}
                if hi != note["hi"]:
                    note["aiHi"] = note.get("aiHi") or note["hi"]     # what Claude wrote, kept
                note["hi"] = hi
            note.update(status="approved" if decision == "approve" else "skipped", decidedBy=actor["id"], decidedAt=now_ms())
            rev = _base_rev(c)
            _upsert_record(c, "coachai", nid, note, now_ms(), rev)
            c.commit()
        finally:
            c.close()
    return 200, {"ok": True, "status": note["status"]}


def _covered(lines):
    """The lines of a note as they go to the crew. One can repeat a passenger's words, and with them a phone number:
    covered as crew_copy() covers it in those."""
    return {k: crew_trace.covered(v) for k, v in lines.items()} if isinstance(lines, dict) else lines


def my_coaching(user_id):
    """The crew member's own approved notes, newest first: the three lines and the week, nothing else."""
    with _lock:
        c = db()
        try:
            me = _crew_record_for(c, user_id)
            # Those that name this person: everybody's, a year of them, are 5 MB each time the page is opened. The rule is below.
            notes = list(_store_rows(c, "coachai", _find(c) + "(data, ?)>0", (_json_text(me.get("id")),)).values()) if me else []
        finally:
            c.close()
    mine = [n for n in notes if n.get("crewId") == (me or {}).get("id") and n.get("status") == "approved"]
    mine.sort(key=lambda n: n.get("week") or "", reverse=True)
    return {"notes": [{"week": n["week"], "hi": _covered(n["hi"]), "en": _covered(n.get("en")), "at": n.get("decidedAt")}
                      for n in mine[:6]]}


AGENT_COACHING_MAX = 200                  # notes in one /agent/coaching answer


def _bus_plate(bus):
    """The plate a bus record is known by, as norm_reg writes it, or None when its regNo gives none.

    The one place a plate is read from a bus. /agent/crew's busReg and the /agent/bus-papers lookup
    both come here, so the busReg a crew member is sent is always a plate that finds that bus's
    papers: the two cannot drift apart."""
    return norm_reg(str(bus.get("regNo") or "")) or None


# What a read-only agent is told about the crew, their coaching notes and a bus's papers (GET
# /agent/crew, /agent/coaching and /agent/bus-papers). Each answer is built field by field, not by
# copying a record and dropping what is private, so a field added to a record later is not sent
# until it is added here. Never sent: a person's Aadhaar, alternate phone, address, birth date,
# blood group, licence, documents or photos; a note's facts, English text, Claude's first words,
# who decided it or the model; a document's number or photo, a bus's owner, chassis or engine, a
# challan's number, offence, place or accused, or the payable amount (only the fine goes out).
# The routes, scopes and status codes are written up in AGENT_API.md.
def agent_crew():
    """The crew who are working now, by name: id, name, role, phone and the plate of their bus.

    Working means `status` is missing (records made before the crew bank have none) or "active".
    Anyone who left or was archived is off the list, and so is anyone whose status is anything
    else: an unknown status is not taken to mean working. busReg is the plate of the bus whose id
    is the person's busId, as norm_reg writes it (MP44ZD0471, however the fleet list spells it),
    or None when they have no bus, the bus has been deleted or has no plate, or the busId is not
    an id at all (a list or a dict in a record must not take the list down). Both ids are the
    records' own ids, the key each is stored under (push guarantees str(data.id) == that key), not a
    field read out of the record, so a record with a strange id field cannot break the list or its
    sort. The phone goes out as the office typed it ("+91 98290-12345", "09829012345"), "" when
    there is none; matching it to a WhatsApp sender is for whoever reads it."""
    with _lock:
        c = db()
        try:
            crew = _store_rows(c, "drivers", photos=False)
            buses = _store_rows(c, "buses")
        finally:
            c.close()
    plates = {bid: _bus_plate(b) for bid, b in buses.items()}
    out = [{"id": rid,
            "name": str(d.get("name") or ""),
            "role": "conductor" if d.get("crewRole") == "conductor" else "driver",
            "phone": str(d.get("phone") or "").strip(),
            "busReg": plates.get(d.get("busId")) if isinstance(d.get("busId"), str) else None}
           for rid, d in crew.items() if d.get("status") in (None, "active")]
    out.sort(key=lambda p: (p["name"], p["id"]))
    return {"crew": out}


def agent_coaching(approved_since):
    """The weekly notes a manager approved at or after `approved_since` (ms), oldest decision first.

    At most AGENT_COACHING_MAX, cut from the new end, so a reader that asks again from the last
    decidedAt it was given walks forward and misses nothing. Approving a note a second time, after
    an edit, stamps it with a new decidedAt, so it comes back; the reader tells it apart by id.
    Each note is its id (the record's own id), the crew member, the week, the three Hindi lines the
    crew member reads (good, fix, tip) and when it was approved. A draft or a skipped note is not
    here at all.

    A note goes out only if it is whole: the crew member's id is non-empty text, `hi` is an object,
    and decidedAt is a number (not a boolean, not text). A record that is not is left out, silently
    and without a log line, and the route still answers with the rest: the reader (operator-agents)
    refuses a whole batch for one bad row, and its cursor could then never move past that note.
    Nothing here can raise on what a record holds."""
    with _lock:
        c = db()
        try:
            notes = _store_rows(c, "coachai", _find(c) + "(data, ?)>0", ('"approved"',))     # the rule is below
        finally:
            c.close()
    out = []
    for nid, n in notes.items():
        at, crew_id, hi = _agent_number(n.get("decidedAt")), n.get("crewId"), n.get("hi")
        if (n.get("status") != "approved" or not nid or at is None or at < approved_since
                or not isinstance(crew_id, str) or not crew_id or not isinstance(hi, dict)):
            continue
        out.append({"id": nid, "crewId": crew_id, "week": n.get("week"),
                    "hi": _covered({k: hi.get(k) for k in ("good", "fix", "tip")}), "decidedAt": at})
    out.sort(key=lambda x: (x["decidedAt"], x["id"]))
    return {"notes": out[:AGENT_COACHING_MAX]}


AGENT_IST_MS = 19800000                   # IST is UTC+5:30
AGENT_DOC_SOON_DAYS = 15                  # the app's docStatus: this many days left, or fewer, is "expiring"
AGENT_EXPIRY_END_MS = 253402214400000     # 9999-12-31 00:00 UTC, the last day _ist_day writes as YYYY-MM-DD
AGENT_NUMBER_MAX = 2 ** 53                # the limit up to which every integer is exact in JavaScript (a JSON reader there)


def _agent_number(v):
    """`v` when it is a plain number, else None: an int or a float (never a bool) of no more than
    AGENT_NUMBER_MAX in size. The one exact comparison does all the refusing. It is false for NaN and
    the infinities, and it cannot raise on a huge int, where math.isfinite does (OverflowError: an
    expiry of 10**400 dropped the connection). A number that size is no expiry, count or fine anyone
    meant, so it is no answer."""
    if isinstance(v, bool) or not isinstance(v, (int, float)):
        return None
    return v if abs(v) <= AGENT_NUMBER_MAX else None


def agent_doc(doc, today):
    """One of a bus's documents as an agent is told of it: its type, the day it expires and where that stands.

    The type is the text the office chose; anything else in that field (a dict, a number) is "".
    `today` is the IST day number now, (ms + 5.5 hours) // a day. The app stores an expiry as epoch
    milliseconds (midnight of the date the office picked), and the date sent is the IST date of that
    instant, so it reads as the office picked it. The thresholds are the app's docStatus thresholds:
    under 0 days left is "expired", 15 or fewer is "expiring", more is "valid". The days are whole IST
    calendar days; the app rounds the difference of two instants instead, which flips about noon IST.
    A paper that expires today has 0 days left, so it is "expiring" until the day is over. An expiry
    that is missing, or is not a plain number of milliseconds between 1970 and the year 9999 (text, a
    boolean, NaN, a number too big to mean a date), is "unknown" with a null expiry: the paper is
    listed and no date is guessed. (In the app, a paper whose stored expiry is null shows as
    expired.) The number and the photo never go out."""
    kind = doc.get("type") if isinstance(doc.get("type"), str) else ""
    ms = _agent_number(doc.get("expiry"))
    if ms is None or not 0 < ms < AGENT_EXPIRY_END_MS:
        return {"type": kind, "expiry": None, "status": "unknown"}
    left = (int(ms) + AGENT_IST_MS) // 86400000 - today
    return {"type": kind, "expiry": _ist_day(ms),
            "status": "expired" if left < 0 else "expiring" if left <= AGENT_DOC_SOON_DAYS else "valid"}


def agent_challans(snap):
    """What an agent is told of a bus's challans from its snapshot: how many are pending, what they add
    up to in fines, and when they were looked up (epoch milliseconds, as stored).

    The fine is what is owed to the government. `pendingPayable`, what eChallan bills to settle
    through its own platform (fine plus its service charge and GST), is not the liability and is
    never sent. None when there is no snapshot, and also when the snapshot is no answer: it is
    flagged providerUnavailable (the lookup never reached the registry, so its empty result is not a
    clean bill), or its figures make no sense: the count must be a whole number of at least 0 (an
    int, or a float like 3.0, which is sent as 3; 2.7 is not whole) and the fine a number of at
    least 0. pendingCount is the provider's pending_count copied as it came, so our own code does
    not guarantee it. A bus checked and found clean is an answer: pending 0."""
    if not isinstance(snap, dict) or snap.get("providerUnavailable"):
        return None
    pending, fine, at = (_agent_number(snap.get(k)) for k in ("pendingCount", "pendingFine", "updatedAt"))
    if (pending is None or fine is None or at is None or pending < 0 or fine < 0
            or not (isinstance(pending, int) or pending.is_integer())):
        return None
    return {"pending": int(pending), "pendingFine": fine, "checkedAt": at}


def agent_bus_papers(reg):
    """(status, body): the papers and the challan totals of the bus whose plate is `reg`.

    The bus is the one whose norm_reg(regNo) equals norm_reg(reg), however either is spelled
    (MP44ZD471 and mp-44-zd-0471 find the same bus). If there is none the answer is 404 with a JSON
    body equal to {"error": "unknown bus"}: operator-agents tells that from an outage by it, so its
    wording is not changed. No plate, or a blank one, names no bus, even if some record has no
    plate. Two records with one plate answer from the lower id, so the answer does not depend on the
    order storage returns them in. The body is {"reg": the padded plate, "docs": [...] in the order
    the office keeps them, "challans": {...} or None}. The snapshot is the one keyed by the padded
    plate, which is how echallan_lookup stores it; one under an older spelling is not read, so a
    lookup that found nothing because of the spelling can never show up as a clean bus."""
    plate = norm_reg(reg)
    with _lock:
        c = db()
        try:
            buses = _store_rows(c, "buses")
            bus = next((buses[bid] for bid in sorted(buses)
                        if plate and _bus_plate(buses[bid]) == plate), None)
            snap = _store_row(c, "challans", plate) if bus else None
        finally:
            c.close()
    if bus is None:
        return 404, {"error": "unknown bus"}
    docs = bus.get("docs")
    today = (now_ms() + AGENT_IST_MS) // 86400000
    return 200, {"reg": plate,
                 # A paper marked removed is not there (round 9's branch, item 1: see _union_papers).
                 "docs": [agent_doc(d, today) for d in docs if isinstance(d, dict) and not d.get("removedAt")]
                 if isinstance(docs, list) else [],
                 "challans": agent_challans(snap)}


# ----------------------------- The advisor, with tools ------------------------------------------
# Opus answers the owner's question by calling read-only tools over the records (advisor_ai.py),
# inside Vercel's 60 s: past AI_ADVISOR_BUDGET_S it is told to answer from what it has.
AI_ADVISOR_BUDGET_S = 30
AI_ADVISOR_TURNS = 6
_ADV_STORES = ("buses", "drivers", "jobcards", "parts", "purchases", "vendors", "incidents", "gatechecks",
               "driverreports", "fuel", "challans", "coachai", "gateai", "meta")
_ADV_RV_MEMO = {"key": None, "rows": None}


def _advisor_records(extra=()):
    """The records the advisor's tools read (advisor_ai.Records), plus any `extra` stores raw."""
    with _lock:
        c = db()
        try:
            stores = {st: _store_rows(c, st, photos=False) for st in tuple(_ADV_STORES) + tuple(extra)}
            _ix, ctx = _crew_review_index(c)
            if _ADV_RV_MEMO["key"] != _CREW_RV_MEMO["key"]:
                ai = _store_rows(c, "rbreviewai")
                _ADV_RV_MEMO.update(key=_CREW_RV_MEMO["key"], rows=advisor_ai.review_rows(
                    list(_store_rows(c, "rbreviews").values()), ctx, ai, CT_day(now_ms() - 365 * 86400000)))
        finally:
            c.close()
    R = advisor_ai.Records(stores, now_ms(), _ADV_RV_MEMO["rows"] or [])
    R.raw = stores
    return R


def advise(actor, question, biz, call=None, clock=time.monotonic):
    if actor.get("role") not in ("owner", "supervisor"):
        return 403, {"error": "forbidden"}
    if not ANTHROPIC_API_KEY and call is None:
        return 501, {"error": "AI not configured on server"}
    call = call or (lambda m, p, b: _anthropic(m, p, b, timeout=max(10, 55 - (clock() - t0))))
    t0 = clock()
    R = _advisor_records()
    system = advisor_ai.SYSTEM.replace("{biz}", biz or "the company") + "\nToday is %s." % CT_day(now_ms())
    messages = [{"role": "user", "content": question}]
    looked = []
    for turn in range(AI_ADVISOR_TURNS):
        last = turn == AI_ADVISOR_TURNS - 1 or clock() - t0 > AI_ADVISOR_BUDGET_S
        if last and turn:
            # Out of time or turns: answer from what has been looked up (the tool definitions stay,
            # since the conversation already holds tool calls).
            messages[-1]["content"].append({"type": "text", "text": "Answer now from what you have; do not call more tools."})
        msg = call("POST", "/messages", {"model": AI_MODEL, "max_tokens": 1500, "system": system, "tools": advisor_ai.TOOLS,
                                         "tool_choice": {"type": "auto"}, "messages": messages})
        content = (msg or {}).get("content") or []
        uses = [b for b in content if b.get("type") == "tool_use"]
        text = "".join(b.get("text", "") for b in content if b.get("type") == "text").strip()
        if not uses or last:
            return 200, {"text": text or "I could not finish looking that up in time. Ask a narrower question.", "looked": looked}
        messages.append({"role": "assistant", "content": content})
        results = []
        for b in uses:
            try:
                out = advisor_ai.run_tool(R, b.get("name"), b.get("input"))
            except Exception as e:                  # a tool bug is reported to the model, not to the user as a 500
                out = {"error": "tool failed: %s" % type(e).__name__}
            looked.append({"tool": b.get("name"), "args": {k: v for k, v in (b.get("input") or {}).items() if k != "text"}})
            results.append({"type": "tool_result", "tool_use_id": b.get("id"), "content": advisor_ai.clip(out)})
        messages.append({"role": "user", "content": results})
    return 200, {"text": "", "looked": looked}


def CT_day(ms):
    import crew_trace
    return crew_trace.day_key(ms)


# ----------------------------- The Monday summary -----------------------------------------------
DIGEST_HOUR_IST = 7                   # written from 07:00 IST on Monday, once a week


def digest_tick(force=False, biz="Mahalaxmi Travels", call=None, now=None):
    if not ANTHROPIC_API_KEY and call is None:
        return 501, {"error": "AI not configured on server (ANTHROPIC_API_KEY)"}
    call = call or _anthropic
    now = now or now_ms()
    week, frm, to = coach_ai.week_of(now)
    if not force and now < to + DIGEST_HOUR_IST * 3600000:
        return 200, {"ok": True, "week": week, "written": False, "why": "not Monday 07:00 yet"}
    with _lock:
        c = db()
        try:
            written = _store_row(c, "digest", "dg-" + week) is not None
        finally:
            c.close()
    if written and not force:
        return 200, {"ok": True, "week": week, "written": False, "why": "already written"}
    R = _advisor_records(extra=("reportai", "coreai"))
    # The 7 days before it is written: on Monday 07:00 that is last week; a mid-week "Write now" is
    # the past 7 days. (Every tool counts back from now, so the two never disagree.)
    since, to = now - 7 * 86400000, now
    R.now = now
    reports = {r.get("id"): r for r in R.reports}
    flags = {
        "unsafe_bus_reports_open": [{"bus": R.reg.get(a.get("busId")), "what": a.get("title")} for a in R.raw["reportai"].values()
                                    if a.get("unsafe") and (reports.get(a.get("report")) or {}).get("status") == "open"][:5],
        "gate_photos_doubted_last_week": sum(1 for g in R.gates if since <= (g.get("startedAt") or 0) < to and any(
            v.get("verdict") != "ok" for v in ((R.gateai.get(g.get("id")) or {}).get("items") or {}).values())),
        "old_parts_flagged_last_week": sum(1 for a in R.raw["coreai"].values() if (a.get("flags") or []) and since <= (a.get("at") or 0) < now),
        "coaching_notes_waiting_approval": sum(1 for n in R.coach if n.get("status") == "draft"),
    }
    f = digest_ai.facts(R, flags)
    d = digest_ai.parse_message(call("POST", "/messages", digest_ai.params_for(f, biz, AI_MODEL)))
    if not d:
        return 502, {"error": "Claude's summary could not be read; try again"}
    rec = dict(d, id="dg-" + week, week=week, model=AI_MODEL, at=now_ms())
    with _lock:
        c = db()
        try:
            rev = _base_rev(c)
            _upsert_record(c, "digest", rec["id"], rec, now_ms(), rev)
            c.commit()
        finally:
            c.close()
    return 200, {"ok": True, "week": week, "written": True, "headline": d["headline"]}


def its_lookup_diag(pnrs):
    """Owner only: look ONE PNR up and return the shape of ITS's answer (field names, messages),
    never its values, and store nothing."""
    if its_lookup is None or not its_lookup.configured():
        return 503, {"error": "ITS lookups are off"}
    p = next((str(x).strip() for x in (pnrs or []) if re.fullmatch(r"\d{5,15}", str(x).strip())), None)
    if not p:
        return 400, {"error": "expected {pnrs: [digits], diag: true}"}
    sess = None
    try:
        sess = its_lookup.Session()
        sess.diag = []
        trip = sess.lookup(p)
        return 200, {"ok": True, "found": bool(trip), "answers": sess.diag}
    except Exception as e:                # noqa: BLE001 - show how far it got
        return 200, {"ok": False, "error": str(e)[:200], "answers": getattr(sess, "diag", [])}


def may_write(role, store):
    # Checked before the owner short-circuit: these stores are written only by the
    # server from an upstream source (GPS telemetry, the eChallan proxy). A client
    # push is always forged, and "owner" is not an exemption — a stolen owner
    # session could otherwise file a clean challan record over a real liability,
    # or invent GPS history.
    if store in SERVER_INGEST_ONLY:
        return False
    if role == "owner":
        return True
    allowed = WRITE_ROLES.get(store)
    if allowed is None:
        return False            # unknown store → deny (allow-list)
    return role in allowed


def _qty(v):
    try:
        return float(v) if v is not None else 0.0
    except (TypeError, ValueError, OverflowError):
        return 0.0


# --- A PART'S COUNT, BY ITS STOCK LINES (contract 4.4 `parts`; docs/v2/plan/saathi-next-small-rules-ui.md 6.1) ---
# A phone that says `"lines": 1` beside a part or a stock line has its counts go by its lines. A line moves its part once,
# as it is stored, and the number on the part is not read: of two storekeepers who each took two off a shelf of ten, both
# sent 8, and one of the issues was lost.

def _goes_by_lines(r):
    return isinstance(r, dict) and r.get("store") in ("parts", "ledger") and r.get("lines") == 1


def _number(v):
    """`v` as a number that can be counted with, or None: text that is none, true and false, and what is out of all measure."""
    if isinstance(v, str):
        try:
            v = float(v)
        except ValueError:
            return None
    return v if isinstance(v, (int, float)) and not isinstance(v, bool) and -1e15 < v < 1e15 else None


def _line_says(line, stamp):
    """What a stock line says of its part: (part, when, what it adds, the shelf count it stands for or None), or None.

    When is its record's stamp: a line is written once, and the stamp is that moment by the server's clock, as the phone
    last heard it, and later than the copy of the part it was made on (v2/db.js putMany). Its own `at` is the phone's clock
    as it stands. By that one, what was handed out on a phone four minutes slow a minute after a shelf count was from
    before it, and moved nothing (25 Dec); it is read only where a record has no stamp."""
    pid, at, n, counted = line.get("partId"), _number(line.get("at")), _number(line.get("qty")), _number(line.get("counted"))
    if not isinstance(pid, str) or at is None or at <= 0 or line.get("_deleted"):
        return None
    if stamp:
        at = stamp
    if counted is not None and counted >= 0:
        return pid, at, 0, counted
    if n is None or n <= 0 or line.get("type") not in ("in", "out"):
        return None
    return pid, at, n if line["type"] == "in" else -n, None


def _in_first_count(part, stamp, actor):
    """Whether a line moves nothing because the part, made on this phone, came with it in its count.

    The part is sent whole the first time, its lines in it, and one of them can still come after it, from a second tab.
    Both apps save the lines of a delivery with the part and list them before it (saveReceive), so none of them is stamped
    later than the part, and whatever is came after it."""
    made = part.get("madeAt")
    return _whole(made) and part.get("_createdBy") == actor["id"] and stamp <= made


def _shelf_counts(c, since, pids, mine):
    """{part: when it was last counted}, by the audits of phones from before the lines.

    Such a phone sends the count itself on its part and says when only in the audit it saves beside it. One that found no
    difference says nothing, as on every phone. Nor does one whose count was not taken (_note_untaken), and nor does one
    of `mine`, the person who sends the lines now: what they took before they counted was in the book they counted by."""
    out = {}
    for text, stamp in c.execute("SELECT data,updatedAt FROM records WHERE store='audits' AND updatedAt>?",
                                 (int(since),)).fetchall():
        try:
            audit = json.loads(text)
        except Exception:
            continue
        if not isinstance(audit, dict) or audit.get("_deleted") or audit.get("by") == mine:
            continue
        for l in _as_list(audit.get("lines")):
            said = _number(l.get("variance")) and _line_says({"partId": l.get("partId"), "at": audit.get("at"),
                                                              "counted": l.get("counted")}, stamp or 0) if isinstance(l, dict) else None
            if said and said[3] is not None and said[0] in pids and said[0] not in _as_list(audit.get("untaken")):
                out[said[0]] = max(out.get(said[0], 0), said[1])
    return out


def _note_untaken(c, audits, untaken):
    """Keep on a shelf count's record, for the server alone, the parts whose count did not become the book's.

    A phone from before the lines sends the count on the part, and the part may be refused as older than a colleague's
    change; the audit that says when it was made is stored all the same. An issue from before that time, coming later from
    a phone that had no signal, then moved nothing, though no count had it: two belts gone from the shelf and never from
    the book, and nobody told.

    `audits`: {id: record} of those this push has stored; `untaken`: the parts it had refused. Noted where they lie: no
    phone needs to hear of it."""
    for rid, audit in audits.items():
        gone = sorted({l["partId"] for l in _as_list(audit.get("lines")) if isinstance(l, dict) and _number(l.get("variance"))
                       and isinstance(l.get("partId"), str) and l["partId"] in untaken})
        if gone:
            c.execute("UPDATE records SET data=? WHERE store='audits' AND id=?", (_json_text(dict(audit, untaken=gone)), rid))


def _say_counts(fresh, audits):
    """What was counted, on the line of a shelf count that was saved before the update and is sent after it.

    Such a line has only the difference to its phone's book; the number stands in the record of the count, saved in the
    same moment. By the difference alone, what a colleague had taken before the count and the phone had not heard of came
    off twice: once in the difference, once by its own line. `fresh`, `audits`: what this push has stored."""
    said = {(l["partId"], _number(a.get("at")), abs(_number(l.get("variance")) or 0)): l.get("counted") for a in audits.values()
            for l in _as_list(a.get("lines")) if isinstance(l, dict) and isinstance(l.get("partId"), str)}
    for line, _ in fresh if said else ():
        if line.get("counted") is None and isinstance(line.get("partId"), str):
            n = said.get((line["partId"], _number(line.get("at")), _number(line.get("qty"))))
            if n is not None:
                line["counted"] = n


def _price_by_lines(part, said, moves_it):
    """What a part costs once these lines are in, and whether one of them came in without a word about its price.

    A delivery's line says what each cost (`rate`), and the average is worked out here, on what was there when it came, as
    both apps do it on what they knew. The price on the phone's part is not read, no more than its count: on a copy from
    before a colleague's delivery it was the old one again, and of a part that was the older one it was lost. `said` is
    [(what the line says, the line, whether it is in the first count)]."""
    have, cost, silent = _number(part.get("qty")) or 0, _number(part.get("unitCost")) or 0, False
    for m, line, first in said:
        if first:
            continue
        if m[3] is not None:
            have = m[3] if moves_it(m) else have
            continue
        n, rate = m[2], _number(line.get("rate"))
        if n > 0 and rate and rate > 0:
            old = have if moves_it(m) else have - n                 # one from before a shelf count is in it already
            cost = math.floor((max(old, 0) * cost + n * rate) / (max(old, 0) + n) + 0.5) if old + n > 0 else rate
        elif n > 0 and "rate" not in line and "unitCost" not in line:
            silent = True               # saved before the update: the part it was sent with has the price
        have += n if moves_it(m) else 0
    return cost, silent


def _count_by_lines(c, fresh, actor):
    """The counts the stock lines this push has just stored come to. `fresh`: [(line, stamp)].

    Returns two: {part: {"before", "now", "stamp"}} for every part here that they move, `now` being the part as it is to
    stand; and {part: when} for a part that is not here and is counted, to go on it when it is stored.

    A shelf count (`counted`) is a number and a time. It sets the count to that number and whatever the book has of the
    part after that time, whichever came first; the time stays on the part, and what is from before it moves nothing. Nor
    does what is from before the count of a phone that has no such line yet (_shelf_counts)."""
    says = {}
    for line, stamp in fresh:
        said = _line_says(line, stamp)
        if said:
            says.setdefault(said[0], []).append((said, line, stamp))
    parts, ids = {}, sorted(says)
    for i in range(0, len(ids), 90):
        some = ids[i:i + 90]
        for pid, text, at in c.execute("SELECT id,data,updatedAt FROM records WHERE store='parts' AND id IN (%s)"
                                       % ",".join("?" * len(some)), tuple(some)).fetchall():
            try:
                part = json.loads(text)
            except Exception:
                part = None
            if isinstance(part, dict) and not part.get("_deleted"):
                parts[pid] = (part, at or 0)
    # Only a line that is older than its part can be from before a count that has come already.
    late = {pid: min(m[1] for m, _, _ in said) for pid, said in says.items() if pid in parts}
    late = {pid: at for pid, at in late.items() if at < parts[pid][1]}
    shelf = _shelf_counts(c, min(late.values()), late, actor["id"]) if late else {}
    since = lambda pid: (_number(parts[pid][0].get("countedAt")) or 0) if pid in parts else 0
    after = lambda pid, m: m[1] > since(pid) and m[1] >= shelf.get(pid, 0)
    newest = {pid: max([m[1] for m, _, _ in said if m[3] is not None and after(pid, m)] or [0]) for pid, said in says.items()}
    first = {pid: at for pid, at in newest.items() if at and pid not in parts}
    counts = {pid: at for pid, at in newest.items() if at and pid in parts}
    book = {}
    if counts:
        for text, stamp in c.execute("SELECT data,updatedAt FROM records WHERE store='ledger' AND updatedAt>=?",
                                     (int(min(counts.values())),)).fetchall():
            try:
                said = _line_says(json.loads(text), stamp or 0)
            except Exception:
                said = None
            if said and said[0] in counts:
                book.setdefault(said[0], []).append(said)
    moved = {}
    for pid in ids:
        if pid not in parts:
            continue
        part, stamp = parts[pid]
        now = dict(part)
        if pid in counts:
            here = book.get(pid, [])
            at, n = max((m[1], m[3]) for m in here + [x[0] for x in says[pid]] if m[3] is not None)
            n += sum(m[2] for m in here if m[1] > at)
            now["countedAt"] = at
        else:
            n = (_number(part.get("qty")) or 0) + sum(m[2] for m, _, upd in says[pid]
                                                      if after(pid, m) and not _in_first_count(part, upd, actor))
        n = round(n, 6)
        n = int(n) if n == int(n) else n
        if n != (_number(part.get("qty")) or 0):
            now["qty"] = n
        cost, silent = _price_by_lines(part, [(m, line, _in_first_count(part, upd, actor)) for m, line, upd in says[pid]],
                                       lambda m: after(pid, m))
        if cost != (_number(part.get("unitCost")) or 0):
            now["unitCost"] = cost
        if now != part:
            now.pop("wholeAt", None)        # a whole count of an older phone from before these lines is `stale`
            moved[pid] = {"before": part, "now": now, "stamp": stamp, "moved": True, "silent": silent}
    return moved, first


_COUNTS = object()                          # where in a push the counts are worked out: after its lines, before its parts


def _put_count(c, pid, m, actor, rev, lines, counted):
    """Store a part as its lines have left it, where the push brought no newer copy of it; the new rev. Above the stamp
    of the copy the phone sent when that copy has another number, so that the phone takes this one with its next pull."""
    upd = m.get("sent") or 0
    if m.get("off") or upd <= m["stamp"]:
        upd = max(upd, now_ms(), m["stamp"]) + 1
    data = dict(m["now"], updatedAt=upd)
    if m["now"] != m["before"]:
        data.update({"_by": actor["id"], "_byRole": actor["role"], "_org": "mahalaxmi"})
        _count_moved(pid, m, counted)
        _log_change(lines, "parts", pid, m["before"], data, actor)
    if not m["moved"]:
        data["wholeAt"] = _whole_at(m["before"], m["stamp"])        # nothing is said of the count
    return _upsert_record(c, "parts", pid, data, upd, rev)


def _count_moved(pid, m, counted):
    """Note a count that lines moved, for `stockmoves`."""
    was, now_q = _qty(m["before"].get("qty")), _qty(m["now"].get("qty"))
    if was != now_q:
        counted.append((pid, was, now_q))


def _as_list(v):
    """`v` if it is a list, else an empty one: what a record holds in a list's place may be anything a client sent."""
    return v if isinstance(v, list) else []


def _parts_key(line):
    return v2_outside.hashable((line.get("partId"), bool(line.get("reused"))))


def _merge_parts_used(old_lines, new_lines):
    """Keep every part already on a job card, at the quantity it already had.

    A `partsUsed` line is a copy of a stock-ledger row: the part has physically
    left the store against this card. Nothing in the app ever takes one back
    off, so a write that is missing a line is not someone removing a part — it
    is a device that loaded the card before the part was issued. Plain
    last-write-wins would drop the line while the stock stayed down, and the
    shortfall would land in the pilferage radar as if somebody had walked out
    with it.

    Merging rather than refusing matters: that stale write usually carries real
    work (hours, photos), and refusing it would lose that instead."""
    merged = []
    seen = {}
    for line in _as_list(new_lines):
        if not isinstance(line, dict):
            continue
        copy = dict(line)
        merged.append(copy)
        seen.setdefault(_parts_key(line), copy)
    for line in _as_list(old_lines):
        if not isinstance(line, dict):
            continue
        key = _parts_key(line)
        kept = seen.get(key)
        if kept is None:
            copy = dict(line)
            merged.append(copy)
            seen[key] = copy
        elif _qty(line.get("qty")) > _qty(kept.get("qty")):
            kept["qty"] = line.get("qty")
            kept["cost"] = line.get("cost")
    return merged


# ------------------- the field-level merge (contract §4.4) -----------------
#
# `LIVE-ISSUES.md` issue 1: a record that loses push()'s `upd > stored` test was
# not applied, not counted and not named, so the change sat in that phone's
# database while "Waiting to send" dropped to zero. The fix is NOT to ask
# somebody which copy to keep: `updatedAt` comes from the pushing device's clock,
# which is the same clock the bug depends on, so a phone set forward wins every
# comparison and a phone set back is asked to confirm an overwrite on every save
# until it learns the dialog means nothing. No screen adjudicates a clock.
#
# Instead the server merges where the fields are independent, by a DOMAIN rule
# that needs no clock and no guess at intent. `_merge_parts_used` has been doing
# exactly this for one field since before this was written -- "a missing line is
# a stale device, not a removal, because the stock already left the store" --
# and it is why `partsUsed` has never been lost to staleness while the rest of
# the card has. A merged payload is re-stamped `max(upd+1, now)` by step 5, so
# step 6's comparison cannot drop it. Extending the merge is therefore the whole
# fix, and it changes the ordering condition not at all.
#
# Transcribed from contract §4.4. Nothing here is invented, and `parts.qty` is
# deliberately absent: two storekeepers can both decrement it offline, and nothing
# in the part says which of two numbers is right. Its stock lines do, from a phone
# that says so (_count_by_lines). From any other the last write wins, and `ledger`
# and `stockmoves` "exist to expose this, not prevent it" (`03 §5.5`).

# Arrays unioned by element key, newest copy winning on a collision. `None` means
# the element IS its own key (a URL string, a history entry).
_MERGE_UNION_BY = {
    "jobcards":   {"partRequests": ("id",), "coreReturns": ("id",),
                   "busMoves": ("at", "by"), "beforePhotos": None, "afterPhotos": None,
                   # The vendor's bill, unioned by URL (contract 4.2). Capped at 4
                   # again after the union, below -- see _merge_stale_fields.
                   "billPhotos": None},
    "audits":     {"lines": ("partId",)},
    "fuel":       {"lines": ("partId",)},
    "def":        {"lines": ("partId",)},
    "purchases":  {"lines": ("partId",)},
    "buses":      {"docs": ("type", "number"), "photos": None},
    "routes":     {"stops": ("id",)},
    # By entry id, and (type, at) for the entries v1 wrote before ids existed.
    "components": {"history": v2_outside.history_key},
    "trips":      {"expenses": ("id",)},
}
# A reading that only ever goes up. The odometer arrives from a fuel fill, a job
# card, the WhatsApp capture and document edits, and a LOWER reading is never the
# newer truth — which is a domain rule, so it needs no clock. This is the
# clock-independence proof: the merge is right even when the newer write carries
# the smaller number. The one exception is somebody correcting a reading they can
# see: push() lets the owner whose base is the stored stamp put this down, and the
# owner or a supervisor the readings below (server-bugs report, W2; a bus's own is
# the owner's alone since 22 Dec, and _odo_fix_refusal is how the owner's sheet
# says it).
_MERGE_MAX = {"buses": ("odometer", "odometerAt", "lastServiceOdo")}
# Written by exactly one role each (completeAt is the mechanic's, DECISIONS.md
# §6), so "non-null wins, then larger" decides them without knowing intent.
_MERGE_NONNULL_MAX = {"jobcards": ("startAt", "completeAt", "labourHours",
                                   "odometer", "enterAt", "outAt")}
# Keyed maps merged per key: a key the incoming write does not mention is kept
# from the stored copy. For `gatechecks.items` that is `_merge_parts_used`'s rule
# exactly — an item absent from the write is a stale device, not an un-tick.
_MERGE_BY_KEY = {"drivers": ("docs",), "gatechecks": ("items",),
                 # Which insurer each policy is with: two people linking two
                 # policies at once both keep their link (claim contract §4.3).
                 "meta": ("policyInsurer",)}
# **R** — free text and state two people genuinely can disagree on. No domain
# rule decides these, so they are left exactly as the body sent them and never
# taken from the stored copy: a losing write falls to step 6's named refusal
# instead of being merged behind somebody's back.
_MERGE_REFUSE = {
    "jobcards":   ("problem", "priority", "remark", "notes", "status"),
    "buses":      ("regNo", "company", "model", "chassis", "engine"),
    "drivers":    ("busId", "driverSlot"),
    "components": ("state",),
    # Two people saving one term for one bus write one id; what they typed off the
    # paper is theirs to disagree on (insurance-tracker-contract.md §5.3).
    "policies":   insurance_rules.MERGE_REFUSE_POLICIES,
}
# Server stamps, the redaction marker and the delete flag. Carrying `_deleted`
# over from the stored copy would make un-deleting a record impossible.
# And `sameAs`, which says of a deleted supplier that it was folded (_same_supplier): one brought back is no fold.
_MERGE_NEVER_CARRY = frozenset(_META) | {"_redacted", "_deleted", "sameAs"}
# The stores a merge rule applies to at all. Deliberately absent: `parts` (see
# above); `ledger`, `crewnotes`, `dutylog`, `stockmoves`, `triplog`, which are
# append-only and so have no conflict to resolve; `nightlist`, which is ordered
# from server time instead (contract §5); `rbalias`, whose whole §4.4 rule —
# a person's write clears the AI's `auto`/`reason`/`evidence` and `history` is
# server-accumulated — is already enforced in `_guard_rbalias`, and where a
# carry-over would undo that clearing; and every store no client pushes.
# `claimnotes` is append-only, as `crewnotes`, so it is not here either.
_MERGE_STORES = frozenset({
    "jobcards", "audits", "fuel", "def", "attendance", "purchases", "buses",
    "drivers", "meta", "users", "trips", "components", "gatechecks",
    "driverreports", "incidents", "breakdowns", "vendors", "gatepasses",
    "routes", "usage", "claims", "policies",
})


# THE OWNER PUTS A BUS'S READING RIGHT (contract 4.4, `buses`; the owner's answer of 22 Dec). The record then carries
# `odoFix`: { was, svcWas, at }, the reading and the last service that were wrong, and when. A phone out of signal, or
# one that had yet to hear of a fill, sends it on an old copy, where a lower reading is never the newer truth; `was` is
# what says that the number put down is still the one its person looked at. Corrected once more before the first
# correction had gone, `was` is a number that never came here, and `wasBefore` has the ones that phone put down before it.
def _odo_fix_refusal(stored, data, actor):
    """Why a write that names `odoFix` is not taken, or None: the three readings then stand as they were sent."""
    if actor["role"] not in ODOMETER_ROLES:
        return "only the owner corrects the odometer of a bus"
    fix, here = data.get("odoFix"), stored.get("odometer")
    if not isinstance(fix, dict) or here is None or here not in [fix.get("was")] + _as_list(fix.get("wasBefore")):
        return "the reading of this bus changed after it was opened"
    return None


def _service_after(stored, data, touched):
    """Whether a bus's last service was written above anything the bus has read, and this is the service after it.

    Its reading then stands below the other one: a digit too many there kept every later service out of the record, with
    nobody told, and the next one was counted from a number the bus will not see for years."""
    at, was = data.get("lastServiceDate"), stored.get("lastServiceDate")
    km, had = data.get("lastServiceOdo"), stored.get("lastServiceOdo")
    if not ("lastServiceOdo" in touched and "lastServiceDate" in touched and isinstance(at, (int, float)) and isinstance(km, (int, float))
            and isinstance(had, (int, float)) and had > km > 0) or isinstance(was, (int, float)) and at < was:
        return False
    return all(isinstance(r.get("odometer"), (int, float)) and r["odometer"] < had for r in (stored, data))


def _wrong_ones(stored, data):
    """`odoWrong` once this correction is in: { odometer, lastServiceOdo }, each a list of the numbers that were put
    down. The record's `odoFix` tells of the last one only, and a phone can hold the one before."""
    known = stored.get("odoWrong") if isinstance(stored.get("odoWrong"), dict) else {}
    out = {}
    for f in ("odometer", "lastServiceOdo"):
        was, now, wrong = stored.get(f), data.get(f), list(_as_list(known.get(f)))
        if isinstance(was, (int, float)) and not (isinstance(now, (int, float)) and now >= was) and was not in wrong:
            wrong.append(was)
        if wrong:
            out[f] = wrong[-20:]
    return out


def _wrong_again(stored, data):
    """The stored readings to keep, on a write that does not say what it changed and brings a corrected number again.

    The oldest app sends a bus whole, as it last read it. The larger reading wins there, so the first fill logged on
    such a phone would have put the wrong number back for everybody."""
    wrong, keep = stored.get("odoWrong") if isinstance(stored, dict) else None, {}
    if isinstance(wrong, dict) and not data.get("_deleted"):
        if data.get("odometer") in _as_list(wrong.get("odometer")):
            keep.update({f: stored.get(f) for f in ("odometer", "odometerAt")})
        if data.get("lastServiceOdo") in _as_list(wrong.get("lastServiceOdo")):
            keep["lastServiceOdo"] = stored.get("lastServiceOdo")
    return keep


# A REPORT TAKEN BACK, AND THE JOB CARD MADE FROM IT (contract 4.4, `driverreports`). The card is there, and so is what is
# wrong with the bus: the report is answered by it, though the driver took it back later than the card was made. Refused
# as the older of the two it stood as taken back, with a job card nobody could find from it.
def _answered_all_the_same(data, stored, upd, at):
    """Whether this older write answers a report its driver took back. `data` is then the stored report, answered."""
    if not (isinstance(data, dict) and isinstance(stored, dict) and upd <= at and not data.get("_deleted")
            and not stored.get("_deleted") and stored.get("status") == "cancelled" and not stored.get("jobId")
            and data.get("status") == "addressed" and isinstance(data.get("jobId"), str) and data["jobId"]):
        return False
    said = {f: data[f] for f in ("status", "jobId", "resolvedAt") + tuple(_META) if f in data}
    data.clear()
    data.update(stored, **said)
    return True


def _elem_key(el, fields):
    """How two array elements are judged to be the same thing."""
    if callable(fields):
        return fields(el)
    if fields is None:
        return el if isinstance(el, str) else json.dumps(el, sort_keys=True)
    if not isinstance(el, dict):
        return json.dumps(el, sort_keys=True)
    return v2_outside.hashable(tuple(el.get(f) for f in fields))


def _union_by(old_list, new_list, fields):
    """`_merge_parts_used`'s rule, one level up: an element missing from the
    incoming write is a device that loaded the record before it was added, not
    somebody removing it. Nothing is dropped and nothing is reordered."""
    merged = list(_as_list(new_list))
    seen = {_elem_key(el, fields) for el in merged}
    for el in _as_list(old_list):
        if _elem_key(el, fields) not in seen:
            merged.append(el)
    return merged


# A BUS'S PAPER REMOVED HOLDS (round 9's branch, item 1: the audit's decision of 29 Nov, under the owner's "you decide
# what is right" of 24 Nov, and his to reverse; docs/v2/plan/round9-change-and-refuse-ux.md section 1). `_union_by`
# keeps every stored paper the incoming list does not have, so a paper removed on one phone came back with the next
# write of that bus from any device still holding it -- a phone that had not pulled, the old app -- and the old app's
# own "Remove document" has come back that way since 4 Nov. A removal is therefore a MARK on the paper, kept, never a
# paper left out: `removedAt` and `removedBy`, and a counter, `ver` (missing counts as 0), which removing and adding
# the paper again each raise by one. For two copies of one paper (the same type and number), when their counters
# differ and either copy is marked removed, the higher counter wins; otherwise the incoming copy wins, as _union_by.
# The winner keeps the higher counter, so a counter never goes back. No clock decides anything. Not "the higher counter
# always wins": the old app writes a paper it changed as a new object with no counter, and every later change it made
# to a paper once removed and added again would be thrown away without a word. A paper only one side has is kept, as
# _union_by keeps it, so two people adding two papers at once both keep theirs. `buses.docs` only.
def _paper_ver(paper):
    v = paper.get("ver") if isinstance(paper, dict) else None
    return v if isinstance(v, int) and not isinstance(v, bool) and v > 0 else 0


def _paper_removed(paper):
    return isinstance(paper, dict) and bool(paper.get("removedAt"))


def _union_papers(old_list, new_list, fields=("type", "number")):
    """`_union_by` for a bus's papers, with the rule above for two copies of one paper."""
    old_list, new_list = _as_list(old_list), _as_list(new_list)
    stored = {}
    for el in old_list:
        stored.setdefault(_elem_key(el, fields), el)
    merged, seen = [], set()
    for el in new_list:
        k = _elem_key(el, fields)
        seen.add(k)
        old = stored.get(k)
        if isinstance(el, dict) and isinstance(old, dict):
            vo, vn = _paper_ver(old), _paper_ver(el)
            win = old if (vo != vn and (_paper_removed(old) or _paper_removed(el)) and vo > vn) else el
            top = max(vo, vn)
            if top and _paper_ver(win) != top:
                win = dict(win, ver=top)
            el = win
        merged.append(el)
    for el in old_list:
        if _elem_key(el, fields) not in seen:
            merged.append(el)
    return merged


# The array fields merged by a rule of their own, not _union_by (the key is still _MERGE_UNION_BY's).
_MERGE_UNION_FN = {("buses", "docs"): _union_papers}


# A STOP TAKEN OFF A ROUTE STAYS OFF (22 Dec). _union_by keeps every stored stop the incoming list does not have, so a
# removal, which was only the shorter list, came back with the answer to it. A route therefore keeps the names of the
# stops taken off, `stopsRemoved`: [{id, removedAt, removedBy}], a list that only grows. Not a mark on the stop itself,
# as a bus's paper has (_union_papers): the old app would show such a stop, and note the bus's arrivals at it. And no
# counter: the id of a stop is made once and never used again. The old app's own removal is still the shorter list,
# which nothing tells from a phone that has not heard of the stop, so that one comes back as it always has; but for the
# last one, which takes the route with it: a route is deleted no other way, so the stops on the deleted one are off.
def _stops_off(route):
    """The stops taken off a route, id -> mark."""
    out = {}
    for m in _as_list(route.get("stopsRemoved")):
        if isinstance(m, dict) and isinstance(m.get("id"), str) and m["id"]:
            out[m["id"]] = m
    return out


def _stop_id(s):
    return s["id"] if isinstance(s, dict) and isinstance(s.get("id"), str) else None


def _without(stops, off):
    return [s for s in _as_list(stops) if _stop_id(s) not in off]


def _route_stops(data, stored, upd, stamp, clamped, actor):
    """A route as sent, made to hold what was taken off it, here or on the phone. True when what stands in `data` now has
    to be stored above both stamps, whichever is the older.

    An older copy that says something new of the stops, one taken off or one added, gets just that onto the stored
    route: the rest of it is older than what stands here. One that says nothing new is judged by its stamp as before."""
    off, new = _stops_off(stored), _stops_off(data)
    if data.get("_deleted"):
        for s in _as_list(data.get("stops")):
            if _stop_id(s):
                new.setdefault(s["id"], {})
    said = [i for i in new if i not in off]
    for i in said:
        at = new[i].get("removedAt")
        off[i] = {"id": i, "removedAt": at if isinstance(at, int) and not isinstance(at, bool) else upd, "removedBy": actor["id"]}
    data.pop("stopsRemoved", None)
    if off:
        data["stopsRemoved"] = list(off.values())
    older, gone = upd <= stamp, bool(stored.get("_deleted"))
    have, sent = _without(stored.get("stops"), off), _without(data.get("stops"), off)
    dropped = len(sent) < len(_as_list(data.get("stops")))
    unseen = clamped or upd >= stamp        # that phone takes the stored route from no pull, unless it is stored again
    known = {_stop_id(s) for s in have}
    added = [s for s in sent if _stop_id(s) and _stop_id(s) not in known]

    def stands(stops):                      # the stored route with these stops, by whoever sent this
        keep = {k: data[k] for k in _META if k in data}
        data.clear()
        data.update(json.loads(json.dumps(stored)), **keep)
        data["stops"] = stops
        if off:
            data["stopsRemoved"] = list(off.values())
        data.pop("_deleted", None)
        if not stops:
            data["_deleted"] = True
        return True

    if data.get("_deleted"):
        # Its last stop was taken off, as far as that phone knew. What others added since stays, and the route with it.
        if gone or not new:
            return False
        if have:
            return stands(have) and (bool(said) or unseen)
        return bool(said) and older
    if older and added and (off or not gone):
        return stands(have + added)
    if older and said and not gone:
        return stands(have)
    if dropped and not sent and not have:   # nothing is left of it, nor of the route
        return stands([]) and (bool(said) or unseen)
    if dropped and not sent and older:      # nothing is left of it
        return stands(have) and unseen
    if dropped:
        data["stops"] = sent
    return dropped and unseen


def _merge_usage(old, data):
    """A usage row's counters, merged per key.

    Contract §4.4 says these ADD. They must not: `trackScreen`/`trackAct` in
    app.js increment a CUMULATIVE row held on the device
    (`r.screens[name] = (r.screens[name] || 0) + 1`, `r.taps++`) and push the
    whole row each time it is dirty, so adding would re-add the running total on
    every push and inflate the adoption report without bound. The counter never
    goes down, so `max` is the domain rule that holds here, and it is the one
    that also survives a retry. Reported to the lead as a contract correction.
    """
    for field in ("screens", "acts"):
        a, b = old.get(field), data.get(field)
        if not isinstance(a, dict):
            continue
        merged = dict(b) if isinstance(b, dict) else {}
        for k, v in a.items():
            if isinstance(v, (int, float)) and isinstance(merged.get(k), (int, float)):
                merged[k] = max(v, merged[k])
            elif k not in merged:
                merged[k] = v
        data[field] = merged
    if isinstance(old.get("taps"), (int, float)):
        data["taps"] = max(old["taps"], data.get("taps") or 0)
    # The slow-action table keeps the WORSE reading: the point of it is the screen
    # that once took four seconds, and an average would hide exactly that.
    a, b = old.get("slow"), data.get("slow")
    if isinstance(a, dict):
        merged = dict(b) if isinstance(b, dict) else {}
        for k, v in a.items():
            cur = merged.get(k)
            if isinstance(v, dict) and isinstance(cur, dict):
                merged[k] = {"n": max(v.get("n") or 0, cur.get("n") or 0),
                             "worstMs": max(v.get("worstMs") or 0, cur.get("worstMs") or 0)}
            elif k not in merged:
                merged[k] = v
        data["slow"] = merged
    if isinstance(old.get("firstAt"), (int, float)):
        data["firstAt"] = min(old["firstAt"], data.get("firstAt") or old["firstAt"])
    if isinstance(old.get("lastAt"), (int, float)):
        data["lastAt"] = max(old["lastAt"], data.get("lastAt") or 0)


def _merge_stale_fields(store, data, old):
    """Merge the stored copy into an accepted write, by domain rule. §4.4.

    Runs after every guard has accepted the write, so no guard's view of the body
    is changed by the merge — a bill a storekeeper may not edit is still refused
    on what the device actually sent, not on a payload the server helped it with.
    """
    if store not in _MERGE_STORES or not isinstance(old, dict) or not old:
        return
    if data.get("_deleted"):
        return                       # a delete is not a partial write to merge into
    if store == "policies" and old.get("_deleted"):
        # A policy term written again at the id of its own tombstone -- a correction taken back, A -> B -> A -- is a
        # whole new write, and there is nothing live to merge it with. The tombstone is the device's old copy plus
        # `_deleted` and `correctedTo` (v2/db.js softDel), and carrying from it put `correctedTo` back on a live term,
        # which is what marks a term as history. What a revived term does keep from before, its enteredBy and
        # enteredAt, _guard_policy has already decided.
        return
    for field, fields in (_MERGE_UNION_BY.get(store) or {}).items():
        if isinstance(old.get(field), list) or isinstance(data.get(field), list):
            union = _MERGE_UNION_FN.get((store, field), _union_by)
            data[field] = union(old.get(field), data.get(field), fields)
    if store == "routes" and data.get("stopsRemoved"):
        data["stops"] = _without(data.get("stops"), _stops_off(data))
    if store == "jobcards":
        # Two devices each holding 3 bill photos would union to 6, and the next
        # write of that card would then be refused for carrying more than 4 -- a
        # refusal nobody can act on. Keep the incoming copy's photos first and cap,
        # so the worst outcome is a duplicate tile lost, never a stuck card.
        if isinstance(data.get("billPhotos"), list):
            data["billPhotos"] = data["billPhotos"][:v2_outside.MAX_BILL_PHOTOS]
        # A pointer, not the record (contract 4.2): when both are set and differ,
        # keep the stored one. The authoritative list is every pass whose jobId is
        # this card, so a pointer one pass behind costs a row's order on one screen.
        for ptr in ("gatePassNo", "gatePassId"):
            if old.get(ptr) and data.get(ptr) and old[ptr] != data[ptr]:
                data[ptr] = old[ptr]
    for field in _MERGE_MAX.get(store, ()):
        a, b = old.get(field), data.get(field)
        if isinstance(a, (int, float)) and isinstance(b, (int, float)):
            data[field] = max(a, b)
        elif isinstance(a, (int, float)) and b is None:
            data[field] = a
    for field in _MERGE_NONNULL_MAX.get(store, ()):
        a, b = old.get(field), data.get(field)
        if isinstance(a, (int, float)) and isinstance(b, (int, float)):
            data[field] = max(a, b)
        elif b is None and a is not None:
            data[field] = a
    for field in _MERGE_BY_KEY.get(store, ()):
        a = old.get(field)
        if isinstance(a, dict):
            merged = dict(a)
            b = data.get(field)
            merged.update(b if isinstance(b, dict) else {})
            data[field] = merged
    if store == "usage":
        _merge_usage(old, data)
    # A field the stored record has and the incoming write does not mention at
    # all is a device that loaded the record before that field was written. Under
    # whole-record last-write-wins it was simply dropped, which is the rest of
    # issue 1: the loser's photos, notes and part requests went with the record.
    # An R field the body DID send is left alone above, so a real collision still
    # reaches step 6's refusal rather than being resolved by a clock.
    never = _MERGE_NEVER_CARRY | set(_MERGE_REFUSE.get(store, ()))
    for k, v in old.items():
        if k not in never and k not in data:
            data[k] = v
    if store == "jobcards":
        _old_round(data)


# The stores whose records may carry `base` and `touched` (contract 4.7): the ones v2's sync engine sends them
# for (v2/db.js R_FIELDS). A pair on any other record is not read, as on bc79b27: no client measures `touched`
# for it, and an empty list from one would put every field of the record back.
_PAIRED_STORES = frozenset({"jobcards", "buses", "drivers", "components", "gatechecks",
                            "breakdowns", "vendors", "purchases", "policies", "claims", "meta", "fuel", "def"})
# What the paired path never puts back: the server's own stamps, the redaction mark and the delete flag, which
# keep their own handling, and the record's own key, which push() has already matched to the id it authorised.
# _SERVER_ONLY's fields are left out beside these: their guard works them out again on every write.
_NOT_PUT_BACK = frozenset(_META) | {"_redacted", "_deleted", "id"}


# SENT AGAIN (contract 4.7): the sendings a record has taken. A phone whose push got no answer cannot tell whether it
# landed, and sends again what its person has made of the record since. Only the server knows, so a record of these
# stores keeps, for each page of the app that wrote it, the number of the last sending it took: a list of
# [who/page, number, the stamp it left the record at, whether it was stored just as it was sent], the latest last.
# Sixteen pages: what falls off the front is a page nobody has sent this record from for sixteen others.
# A record that comes with no sending is judged by its stamp, and `who/` alone, no page, has the last stamp under which
# it came just as it stands: that person's last word on it, though nothing was stored for it.
# It is kept in a column beside the record, never in its data: the build before this one carries every stored field a
# body leaves out into the write, and with one of its own there it would take a stale record for one it corrected.
_HEARD_KEEP = 16
_PAGE = re.compile(r"[a-z0-9]{1,40}")


def _is_sending(v):
    """[page, number], as a phone names one of its sendings."""
    return (isinstance(v, list) and len(v) == 2 and isinstance(v[0], str) and bool(_PAGE.fullmatch(v[0]))
            and isinstance(v[1], int) and not isinstance(v[1], bool) and 0 < v[1] < 2 ** 53)


def _sending(r):
    """What a pushed record says of the sending it came in, `sending`, or None: none said, or not as v2/db.js writes it,
    and then the record is judged by its base and touched alone, as from a phone that says none. `id` names it; `was`
    and `back` name, for a field, an earlier sending of this same change: the first that carried the value the field has
    now, and, for one back at the value it started from, the first that carried another. `over`: the last sending of
    each other page this one comes after."""
    s = r.get("sending")
    if not isinstance(s, dict) or not _is_sending(s.get("id")):
        return None
    said = {"id": s["id"], "was": s.get("was") or {}, "back": s.get("back") or {}, "over": s.get("over") or []}
    if (not isinstance(said["was"], dict) or not isinstance(said["back"], dict) or not isinstance(said["over"], list)
            or not all(_is_sending(v) for v in [*said["was"].values(), *said["back"].values(), *said["over"]])):
        return None
    return said


def _heard(text):
    """The sendings a record has taken, from the column they are kept in."""
    try:
        return json.loads(text) if text else []
    except Exception:
        return []


def _took(heard, who, sending):
    """Whether the record has taken this sending of `who`'s, or one that page made after it."""
    return any(h[0] == who + "/" + sending[0] and h[1] >= sending[1] for h in heard)


def _still_new(touched, said, heard, who, base):
    """`touched`, less every field the record has had this change of already: what is left of a sending sent again.

    A field whose present value an earlier sending carried, and that one was taken: what stands there now came after it,
    from somebody else or from a rule, and the value is not written over it a second time. A field back at the value its
    change started from, when nothing else was ever taken from this phone: its person changed nothing, and naming it
    would undo what somebody wrote there since. (If sixteen pages have written the record since that copy, one that was
    taken may have been forgotten, and the person's word stands.) And nothing at all of a sending the record has had,
    or has had a later one from the same page than: a request the phone gave up on can land after the next one."""
    if _took(heard, who, said["id"]):
        return []
    forgot = len(heard) >= _HEARD_KEEP and heard[0][2] > base
    return [f for f in touched
            if not (f in said["was"] and _took(heard, who, said["was"][f]))
            and (f not in said["back"] or forgot or _took(heard, who, said["back"][f]))]


def _hear(heard, who, said, stamp, as_sent):
    """`heard` with this sending on it, and the ones it comes after from other pages, which are not to land behind it."""
    heard = list(heard)
    for page, no in said["over"] + [said["id"]]:
        had = next((h for h in heard if h[0] == who + "/" + page), None)
        if had and had[1] >= no:
            continue
        if had:
            heard.remove(had)
        heard.append([who + "/" + page, no, stamp, as_sent])
    return heard[-_HEARD_KEEP:]


def _as_it_sent(heard, who, said, stamp, exact=True):
    """Whether the record still stands as this phone itself last sent it: its last word there, answered or not. Not
    `exact`: as it left it, whatever a guard put right in what it sent."""
    pages = [who + "/" + page for page, _ in said["over"] + [said["id"]]]
    return any(h[0] in pages and h[2] == stamp and (h[3] or not exact) for h in heard)


def _retired_unseen(stored, base, upd, row, said, heard, actor):
    """Whether this is an edit of a policy term from a copy of before somebody corrected its last day away.

    A term's id holds its last day, so a correction of the day is a new term and a tombstone of this one, which names it.
    Written over the tombstone, the edit put the wrong term back beside the right one, and what was typed on it, a
    premium, was nowhere to be seen on the policy. Nobody is asked which is right: it is refused as stale, and the phone
    says that somebody changed the policy first. A correction taken back, the day it had after all, is written by
    somebody who has the tombstone, their own or pulled."""
    if not isinstance(stored, dict) or not stored.get("_deleted") or not stored.get("correctedTo"):
        return False
    if said and _as_it_sent(heard, actor["id"], said, row[0], exact=False):
        return False
    return base < (row[0] or 0) if isinstance(base, int) and not isinstance(base, bool) else upd <= (row[0] or 0)


def _note_heard(c, store, rid, heard):
    """The list of a record that is otherwise left as it is: no new stamp and no new rev, so nobody is sent it."""
    c.execute("UPDATE records SET heard=? WHERE store=? AND id=?", (json.dumps(heard), store, rid))


def _rule_keeps(store, field):
    """Whether a domain rule (4.4) brings the stored value of `field` back when a body leaves it out: a reading
    merged as the larger, a list unioned, a map merged per key, a job card's parts, a piece's history."""
    return (field in (_MERGE_UNION_BY.get(store) or {}) or field in _MERGE_MAX.get(store, ())
            or field in _MERGE_NONNULL_MAX.get(store, ()) or field in _MERGE_BY_KEY.get(store, ())
            or (store, field) in (("jobcards", "partsUsed"), ("components", "history")))


def _keep_untouched(store, data, stored, touched, actor):
    """A write sent with `base` and `touched` keeps the stored value of every field it did not change. D2, 4.7.

    A phone sends the whole record, so its copy of a field somebody changed since went back in as if it were
    an edit: a storekeeper's part issue made offline gave a card back to the mechanic it had been taken from
    (review of 18 Dec, R2-2), as a mechanic's note re-opened a card the supervisor had closed (D2). `touched`
    is the phone's list of the fields it changed; every other one is set to the stored row's, or removed where
    the stored row has none. Called after the replay check, which judges what the phone sent, and before the
    guards, which then judge the change the phone made on the record as it stands.

    A field the phone names and no longer has stays removed. The merge carries over a field a body leaves
    out, so it is held here as None, which every guard judges as that field cleared, and push() takes it out
    again after the merge: a guard that took a missing field to mean "keep" -- the outside fields, a crew
    record's login -- refuses its removal as it refuses its clearing. Not a field a domain rule brings back (a
    larger reading, a unioned list), which the merge restores whatever touched says; and not one this role
    never receives (redact_for), which naming does not remove any more than leaving it out ever did. Returns
    the fields held as None."""
    named = set(touched)
    skip = _NOT_PUT_BACK | set(_SERVER_ONLY.get(store, ()))
    cleared, unseen = [], None
    for k in set(stored) | set(data):
        if k in skip:
            continue
        if k not in named:
            if k in stored:
                data[k] = stored[k]
            else:
                data.pop(k, None)
        elif k not in data and not _rule_keeps(store, k):
            if unseen is None:
                seen = redact_for(actor, {"store": store, "data": stored})
                unseen = set(stored) - set(seen["data"]) if seen else set(stored)
            if k in unseen:
                data[k] = stored[k]
            else:
                data[k] = None
                cleared.append(k)
    return cleared


def _papers_said(r):
    """Which papers of a bus or a crew member a push says it changed: {(type, number)}, or None when it does not say. Contract 4.7.

    `papers` is [[type, number], ...] beside `touched` (v2/db.js _papersNamed). Anything else, and a phone from before
    it, says nothing, and the list is joined as it was: every paper that comes in wins (_union_papers). A crew
    member's papers are a map by kind, one of each, and [kind, null] names one."""
    said = r.get("papers")
    if not isinstance(said, list) or not all(isinstance(p, list) and len(p) == 2 for p in said):
        return None
    return {_elem_key({"type": p[0], "number": p[1]}, ("type", "number")) for p in said}


def _keep_papers(data, stored, named):
    """The papers of a bus or a crew member this push did not name are the stored ones again, before the guards and the merge.

    `docs` is one field and holds every paper of the bus, so _keep_untouched can only take it or leave it, and two people
    who put two different papers right undid each other: the later push carried its old copy of the other's paper, and
    that one won for being the one coming in. Where several papers share a type and a number, as two with none do, all
    the stored ones stand for all of them. A paper the row does not have stays as sent; one left out of the list is
    brought back by the merge, as before."""
    fields, kept, there, met = ("type", "number"), [], {}, set()
    ours, theirs = data.get("docs"), stored.get("docs")
    if isinstance(ours, dict) or isinstance(theirs, dict):          # a crew member's
        if isinstance(ours, dict) and isinstance(theirs, dict):
            data["docs"] = {**ours, **{k: d for k, d in theirs.items() if _elem_key({"type": k, "number": None}, fields) not in named}}
        return
    for el in _as_list(stored.get("docs")):
        there.setdefault(_elem_key(el, fields), []).append(el)
    for el in _as_list(data.get("docs")):
        k = _elem_key(el, fields)
        if k in named or k not in there:
            kept.append(el)
        elif k not in met:
            met.add(k)
            kept.extend(there[k])
    data["docs"] = kept


def _decided_unseen(stored, data, seen, actor):
    """Why a go or a hold sent with `base` and `touched` does not count, when the check was sent to the office
    again since the copy it was decided on; or None. Contract 4.7, amendment of 22 Dec.

    The put-back judges a change against the stored record, which is right for a field and wrong for a decision: a
    go given while only the AC had failed landed on the same check held, re-checked and sent again since, now with
    a worn tyre nobody in the office had seen. What a person decided on is one sending, and `sentAt`, stamped here
    at each, names it: the items cannot change between one sending and the next. `seen` is the one in the record
    as the phone sent it, read before the put-back makes it the stored one. The base cannot say it, since a phone
    moves the base of a change it still owes onto each newer copy it pulls. Whoever ran the check has the guard's
    own refusal, and without the pair the guard compares the whole check, as before."""
    if (stored.get("status") == "awaiting" and data.get("status") in ("approved", "held")
            and actor["role"] in MANAGER_ROLES and stored.get("userId") != actor["id"]
            and seen != stored.get("sentAt")):
        return "this check was sent again after you opened it: look at it again, then decide"
    return None


def _gate_marks_back(data, stored, paired, actor):
    """Put back what the server wrote on a gate check, on a write by whoever fills the check in; whether that
    changed what they sent.

    When it was sent and released, and the decisions before the last, are the server's (contract 4.4), and nothing
    kept the phone at the bus from writing over them. An earlier sending's `sentAt` put back on a later one let a go
    given on the first stand for the second (_decided_unseen). Who ran the check is the server's too, and a phone
    has no `userId` to send until it has pulled its own start back: without base and touched an item ticked before
    then was refused, "who did the check, when and the selfie cannot be changed". A missing one is the sender, and
    the guard judges it as it judges one that is sent; with the pair, _keep_untouched puts it back. The step that
    stamps these does so in the guard, after this. A check just started has none of them (`stored` is empty): a
    modified app could start one with a go on it that the owner never gave, which v1 shows as the check's history.
    What the office sends is compared as sent."""
    if stored and actor["role"] in MANAGER_ROLES and stored.get("userId") != actor["id"]:
        return False
    was = dict(data)
    for f in ("sentAt", "releasedAt", "pastDecisions"):
        if f in stored:
            data[f] = stored[f]
        else:
            data.pop(f, None)
    if not paired:
        data.setdefault("userId", actor["id"])
    return data != was


# A POOR REPAIR GOES BACK (contract 4.4, `jobcards`; docs/v2/plan/saathi-next-follow-up-ui.md section 1). The job is open
# again as if nobody had started it, and what it was stands in an entry of `reworks`: who sent it back, when, why, who had
# worked on it, and the seven fields below as they were. The list and its count are the server's. A phone says that it
# sends the job back and with which words, and no more, so an older copy, which comes in whole, cannot take an entry off
# the card or bring the closing or the times of the round before back.
#
# HOW OFTEN IT WAS SENT BACK SAYS WHICH REPAIR A COPY IS ABOUT (the check of 25 Dec), and no clock does. A start, a finish, a
# closing and a sign-off are each of one repair, and the count of the phone's copy is the one its person had before them:
#   - lower than the server's: they had not heard that the job was sent back. What they say of the work is of the repair
#     before, the photos that come with it too; their note, their hours and their parts land.
#   - higher: they sent it back themselves, and may have repaired and closed it again before they had a signal.
#   - the same: they knew, and it is judged as it always was.
_CLOSING = ("closedAt", "closedBy", "verifiedAt", "verifiedBy")
_WORKED = ("startAt", "completeAt", "outAt")
_STEPS = ("status",) + _CLOSING + _WORKED
REWORK_REASON_MAX, REWORK_REASONS_MAX = 200, 1000       # one person's words; and no more are added past


def _rounds(card):
    """The times a job card was sent back, the latest last."""
    return [e for e in _as_list(card.get("reworks")) if isinstance(e, dict)]


def _times_back(card):
    """How often the job was sent back, as this copy of the card has it. The first app counts and writes no entry."""
    return max(int(_number(card.get("reworkCount")) or 0), len(_rounds(card)))


def _put_back(data, stored, fields):
    for f in fields:
        if f in stored:
            data[f] = stored[f]
        else:
            data.pop(f, None)


def _old_round(data):
    """Empties a start, a finish or an out that the card was sent back with: the first app sends a job back with its times on
    it, and the merge puts a stored one back onto the very write that empties it."""
    rounds = _rounds(data)
    for f in _WORKED:
        if data.get(f) is not None and any(e.get(f) == data[f] for e in rounds):
            data[f] = None


def _after_photos(stored, data):
    """How many after photos the card has with this write: a photo is one, however often it is named."""
    return len({_elem_key(p, None) for p in _as_list(stored.get("afterPhotos")) + _as_list(data.get("afterPhotos"))})


def _new_rounds(data, stored, came, actor):
    """The entries for the times this phone sent the job back that the server has not heard of: (the entries, why not).

    The first is about the closing the server has, which is the server's to tell. A later one, or one of a job the server
    has as open, is about a closing the phone made itself and sent back before either had gone: that is in its entry only."""
    made, prev, here = [], stored.get("status"), _after_photos(stored, {})
    shut, again = prev in v2_outside.CLOSED, came.get("status") in v2_outside.CLOSED
    if shut and again and came.get("closedAt") == stored.get("closedAt"):
        return made, None                                   # it is closed as it was: nobody sent this back
    for e in _rounds(came)[len(_rounds(stored)):] or [None]:    # none: the first app writes no entry, and gives no reason
        theirs = shut and not made
        if not theirs and not (e and _whole(e.get("closedAt"))):
            continue
        rid, why, had = (e or {}).get("id"), (e or {}).get("reason"), _number((e or {}).get("after"))
        why = why.strip()[:REWORK_REASON_MAX] if isinstance(why, str) else ""
        if e and not why:
            return [], "sending a job back needs a reason"
        if theirs:
            was = dict({f: stored.get(f) for f in _CLOSING + _WORKED}, **{"from": prev, "labourHours": stored.get("labourHours")})
        else:
            told = [{} if made else stored, e]              # the server's own word on a start or a finish first
            was = dict({f: next((x[f] for x in told if _whole(x.get(f))), None) for f in _WORKED}, closedAt=e["closedAt"],
                       closedBy=actor["id"], verifiedAt=None, verifiedBy=None, labourHours=_number(e.get("labourHours")),
                       **{"from": "done"})
        # What had been photographed by then: what the server has, and of what comes with this the phone's own number.
        here = min(_after_photos(stored, data), max(here, had)) if had is not None else here if again else _after_photos(stored, data)
        made.append(dict({"id": rid[:80] if isinstance(rid, str) and rid and not _UNSAFE_ID.search(rid) else "rw-" + uuid.uuid4().hex[:12],
                          "reason": why, "at": now_ms(), "by": actor["id"], "crew": _job_crew(stored), "after": here}, **was))
    return made, None


def _both_reasons(data, stored, came, actor):
    """Two people sent one job back, and the entry of the first stands. What the second found wrong is to be repaired as
    well, so their words join that entry, with their name (they were dropped, and nobody was told: 25 Dec 2026). Words that
    stand there already, their own sent again or the same said by both, are not said twice."""
    rounds, joined = _rounds(stored), False
    for i, mine in enumerate(_rounds(came)[:len(rounds)]):
        why, said = [x.strip() if isinstance(x, str) else "" for x in (mine.get("reason"), rounds[i].get("reason"))]
        why = why[:REWORK_REASON_MAX]
        if why and why.lower() not in said.lower() and len(said) < REWORK_REASONS_MAX:
            rounds[i] = dict(rounds[i], reason=" / ".join(x for x in (said, "%s: %s" % (actor.get("name") or "", why)) if x))
            joined = True
    if joined:
        data["reworks"] = rounds


def _sent_back(data, stored, actor, named, came):
    """A job card as pushed, made to hold to the times it was sent back, and sent back where this write does that:
    (whether that changed what was sent, why it is refused or None).

    `named` is `touched`, of a write with a pair, else None; `came` is the card as the phone has it, what it did not name as
    well. Called before the guards, and of a write without a pair before push() asks what they changed: an older copy put
    right here is no correction that would bring the rest of it in."""
    was, closed, prev, status = dict(data), v2_outside.CLOSED, stored.get("status"), came.get("status")
    _put_back(data, stored, [f for f in ("reworks", "reworkCount") if f in stored or data.get(f)])
    if data.get("_deleted") or stored.get("_deleted") or not isinstance(status, str):
        return data != was, None
    rounds, had, has = _rounds(stored), _times_back(stored), _times_back(came)
    manager = actor["role"] in MANAGER_ROLES
    said = manager and (named is None or "reworks" in named or "reworkCount" in named)
    made, why_not = _new_rounds(data, stored, came, actor) if said and has > had else ([], None)
    if why_not:
        return data != was, why_not
    if made:
        data["reworks"], data["reworkCount"] = _as_list(stored.get("reworks")) + made, had + len(made)
        data.update({f: came.get(f) for f in _STEPS})       # what was done since is this phone's to say, named or not
        data.update(closedBy=None, verifiedAt=None, verifiedBy=None)
        data.update({"status": "done"} if status in closed else {"closedAt": None})         # closed again: the guard's to judge
    elif has < had:
        # A sign-off is left to the guard, which says that there is nothing closed to sign.
        if data.get("status") != "verified" or prev in closed or any(e.get("verifiedAt") == data.get("verifiedAt") for e in rounds):
            _put_back(data, stored, _STEPS)
        late = _after_photos(stored, data) - _after_photos(stored, {})
        if late and rounds:
            data["reworks"] = data["reworks"][:-1] + [dict(rounds[-1], after=(_number(rounds[-1].get("after")) or 0) + late)]
    elif had and manager and named is not None and "reworks" in named:
        # Sent back here as well, and somebody else's entry, or this one sent before, stands. What the phone's own took off
        # is off already; what its person did after it is of this repair.
        _both_reasons(data, stored, came, actor)
        own = {f: came[f] for f in _WORKED if came.get(f) is not None}
        _put_back(data, stored, _STEPS)
        if prev not in closed:
            data.update({f: v for f, v in own.items() if data.get(f) is None})
            if status in closed:
                data.update(status="done", closedAt=came.get("closedAt"))
    elif prev in closed and data.get("status") not in closed:
        # A copy from when the job was open. On a card never sent back, one without a pair opens it as it always has. When
        # the bus went out is the office's too, and the guard would refuse anybody else the whole copy for it.
        if (named is None and had or named is not None and not manager) and (manager or prev == "done"):
            _put_back(data, stored, ("status",) + _CLOSING + (() if manager else ("outAt",)))
    elif prev in closed and stored.get("closedAt") and data.get("closedAt") != stored["closedAt"]:
        # Closed already: a second closing, late, changes nothing of the first, nor of the sign-off it has had since.
        _put_back(data, stored, _CLOSING if data["status"] == "verified" else ("status",) + _CLOSING)
    elif prev not in closed and data.get("status") == "done" and any(e.get("closedAt") == data.get("closedAt") for e in rounds):
        _put_back(data, stored, ("status",) + _CLOSING)             # the very closing it was sent back from
    if _rounds(data):
        for f in _CLOSING + _WORKED:
            if stored.get(f) is None:
                data.setdefault(f, None)            # or the guard and the merge add it: a correction, and no news
        _old_round(data)
    return data != was, None


def _sent_again(store, data, stored, seen, actor):
    """Whether this write, which is not the stored record field for field, is the one that stored it, sent again
    because its answer never arrived. Contract 2.2 and 4.7.

    The phone sends what it sent before, so the two differ by what the server wrote into the record as it landed, and
    the guards judged that difference as a change: every step of a gate check was refused although it had landed
    ("only a check waiting for the office can be approved or held", for the hold just given), a check-in the server
    had put its own time on could not be sent twice, and a name on redBus was dated again. Only what the server writes
    is set aside. Any other field that differs, or anybody else's write since, and the guards judge it as ever; and
    push() asks only for a phone that has yet to pull the stored record.

    One write is known again after somebody else's: the sending of a check the office has decided on since. A hold was
    undone by the sending it answered, or the person at the bus told that the server had not accepted it. That it is
    this sending, and not a later one, shows in `seen`, the `sentAt` it came with: a check sent back as it is after a
    hold carries the one the hold was about."""
    if store == "gatechecks" and stored.get("userId") == actor["id"]:
        # The items that ever failed are worked out from the stored ones, from the second save on; until then a check
        # the office started has the driver's name as the crew record has it.
        aside = ("failedBefore",) if "failedBefore" in stored else () if actor["role"] == "driver" else ("driverName",)
        past = stored.get("pastDecisions")
        last = past[-1] if isinstance(past, list) and past else None
        if (data.get("status") == "awaiting" and seen != stored.get("sentAt")
                and data.get("decision") in (last, stored.get("decision"))):
            aside += ("status", "decision")
        return _same_except(stored, data, aside)
    if store == "meta" and str(stored.get("key")).startswith(_AWAY):    # whoever wrote it since: the press has had its say
        return _tap_known(data, stored) and not data.get("_deleted")
    if store == "driverreports" and stored.get("_createdBy") == actor["id"]:
        # As filed; what became of it since is not in it. A tick that is none was not kept, so the sending still has it.
        odd = () if data.get("unsafe") is True or stored.get("unsafe") else ("unsafe",)
        return (data.get("status") == "open" and not data.get("jobId")
                and _same_except(stored, data, ("status", "jobId", "resolvedAt") + odd))
    if stored.get("_by") != actor["id"]:
        return False
    if store == "gatechecks":
        said, stands = data.get("decision"), stored.get("decision")
        return (isinstance(said, dict) and isinstance(stands, dict)
                and _same_except(stands, said, ("by", "byRole", "at") + (() if said.get("verdict") else ("verdict",)))
                and _same_except(stored, data, ("decision", "pastDecisions")))
    if store == "attendance":
        got = stored.get("receivedAt")
        return (isinstance(got, (int, float)) and stored.get("at") == got
                and _check_in_time(data.get("at"), got) is None
                and _same_except(stored, data, _REPLAY_STAMPED[store] + ("at",)))
    if store == "nightlist":
        said, stands = data.get("buses"), stored.get("buses") or {}
        return (isinstance(said, dict) and _same_except(stored, data, ("buses",))
                and all(isinstance(e, dict) and b in stands and e.get("running") is stands[b].get("running")
                        for b, e in said.items()))
    return store in _FILLED_IN and _same_except(stored, data, _FILLED_IN[store])


# THE SAME NEW SUPPLIER TYPED ON TWO PHONES (contract 4.4, `vendors`). Neither had heard of the other's, so each made a
# record, and the bills of one shop stood under two. The second to arrive is folded: stored as deleted, `sameAs` the
# first. What only it says of the shop goes to the first, what it says otherwise into the first one's notes, and its
# bills go to the first (_bills_follow, _shop_of). Two tax numbers are two shops, whatever their name.
_FOLD_FILLS = ("notes", "phone", "gstin", "city", "email", "category")


def _supplier_name(d):
    """A supplier's name as the app compares two (sameName in next/screens/counter.js)."""
    name = d.get("name") if isinstance(d, dict) else None
    return " ".join(name.split()).lower() if isinstance(name, str) else ""


def _tax_no(d):
    """A supplier's GSTIN as two are compared: capitals and spaces are only how it was typed."""
    no = d.get("gstin")
    return "".join(no.split()).upper() if isinstance(no, str) else ""


def _same_supplier(c, rid, data, existing):
    """(id, record, stamp) of the live supplier this new one is, or None. New: not here, or here as folded. Suppliers
    that are both here already stay as they are, and so does one from the supplier list, which has an id of its own.

    One that was folded stays with the one that has its bills for as long as its phone calls it what it did, whatever
    number that phone gives it before it has heard: come back as a shop of its own, it had none of them."""
    name, no = _supplier_name(data), _tax_no(data)
    if (not name or data.get("_deleted") or data.get("extId")
            or existing is not None and not (existing.get("_deleted") and existing.get("sameAs"))):
        return None
    has_bills = _shop_of(c, rid) if existing is not None and _supplier_name(existing) == name else None
    found = []
    for vid, text, at in c.execute("SELECT id,data,updatedAt FROM records WHERE store='vendors'").fetchall():
        try:
            v = json.loads(text)
        except Exception:
            continue
        if vid == has_bills and vid != rid and isinstance(v, dict) and not v.get("_deleted"):
            return vid, v, at
        if vid != rid and isinstance(v, dict) and not v.get("_deleted") and _supplier_name(v) == name:
            theirs, made = _tax_no(v), v.get("createdAt")
            if not (no and theirs) or no == theirs:
                found.append((not (no and theirs), made if _whole(made) else 0, vid, v, at))
    # The one with its number, or the oldest, where there were two before this.
    return min(found, key=lambda f: f[:3])[2:] if found else None


def _in_words(field, text, value):
    """Whether `text` has `value` in it already. A phone number is the same number with a country code or spaces."""
    if field == "phone":
        ours = re.sub(r"[^0-9]", "", value)[-10:]
        if ours:
            return ours in re.sub(r"[^0-9]", "", text)
    return " ".join(value.lower().split()) in " ".join(text.lower().split())


def _fill_supplier(c, first, data, actor, rev, lines):
    """What the first of two same suppliers lacks, from the second, and at the end of its notes what the second says
    otherwise: a bill's phone number typed on one phone is nowhere else. The rev handed out last."""
    vid, was, at = first
    said = lambda d, f: str(d[f]).strip() if isinstance(d.get(f), (str, int, float)) else ""
    more, notes = {}, said(was, "notes")
    for f in _FOLD_FILLS:
        new, old = said(data, f), said(was, f)
        if new and not old and f != "notes":
            more[f] = data[f]
        elif new and not _in_words(f, old, new) and not _in_words(f, notes, new):
            notes = notes + " \u00b7 " + new if notes else new
    if notes != said(was, "notes"):
        more["notes"] = notes
    if not more:
        return rev
    now = dict(was, _by=actor["id"], _byRole=actor["role"], **more)
    _log_change(lines, "vendors", vid, was, now, actor)
    upd = max(now_ms(), (at or 0) + 1)
    return _upsert_record(c, "vendors", vid, dict(now, updatedAt=upd), upd, rev)


def _bills_follow(c, folded, first, rev):
    """The bills stored under a supplier that is folded now, stored again under the first. The rev handed out last."""
    for rid, text, at in c.execute("SELECT id,data,updatedAt FROM records WHERE store='purchases' AND %s(data, ?)>0"
                                   % _find(c), (json.dumps(folded),)).fetchall():
        try:
            bill = json.loads(text)
        except Exception:
            continue
        if isinstance(bill, dict) and bill.get("vendorId") == folded and not bill.get("_deleted"):
            upd = max(now_ms(), (at or 0) + 1)
            rev = _upsert_record(c, "purchases", rid, dict(bill, vendorId=first, updatedAt=upd), upd, rev)
    return rev


def _shop_of(c, vid):
    """The supplier a bill with this one's id belongs to: the one it was folded into, or itself. A bill waits on its
    phone for the picture of the paper, so it often comes after its supplier has been folded."""
    stands = vid
    for _ in range(8):
        row = c.execute("SELECT data FROM records WHERE store='vendors' AND id=?", (stands,)).fetchone()
        try:
            v = json.loads(row[0]) if row else None
        except Exception:
            v = None
        if not (isinstance(v, dict) and v.get("_deleted") and isinstance(v.get("sameAs"), str)):
            break
        stands = v["sameAs"]
    return stands


def _log_stock_moves(c, moves, ledger_rows, actor, rev, counted=()):
    """Append an immutable record of each quantity change in one push.

    The store role can legitimately edit `parts`, so this is not about refusing
    the write — it is about making sure it cannot happen quietly. A change is
    `justified` only when the ledger rows this push actually STORED for that part
    account for it exactly: stock in minus stock out equals the change in the
    count. It used to be enough that any ledger record for the part appeared in
    the request — one that was refused or never saved counted, and a one-unit
    issue excused a ten-unit drop.

    `counted` are the counts worked out here from the lines themselves (_count_by_lines), which account for all of it.

    Each row gets a random id. The id was part + millisecond, so two moves of one
    part in the same millisecond overwrote each other and the larger one vanished.
    """
    net = {}
    for l in ledger_rows:
        pid = l.get("partId")
        q = _qty(l.get("qty"))
        net[pid] = net.get(pid, 0.0) + (q if l.get("type") == "in" else -q if l.get("type") == "out" else 0.0)
    total = {}
    for pid, was, now_q in moves:
        total[pid] = total.get(pid, 0.0) + (now_q - was)
    for pid, was, now_q, justified in ([m + (m[0] in net and abs(net[m[0]] - total[m[0]]) < 1e-9,) for m in moves]
                                       + [m + (True,) for m in counted]):
        mid = "sm-" + uuid.uuid4().hex
        rev = _upsert_record(c, "stockmoves", mid, {
            "id": mid, "partId": pid,
            "was": was, "now": now_q, "delta": now_q - was,
            "by": actor["id"], "byRole": actor["role"],
            "justified": justified, "at": now_ms(),
        }, now_ms(), rev)
    return rev


# What marking somebody left or archived writes beside the status (Next crew.js leftPatch and archivePatch,
# v2 people.js, the old app's crew exit and archive), and so what stands with it against a copy from before.
_DEPARTURE = ("status", "leftAt", "leftReasonKey", "leftNote", "leftReason", "rehire", "archivedAt")


def _undoes_departure(stored, data):
    """Whether this write of a crew record says active for somebody marked left or archived, and nobody brought
    them back (review of 18 Dec, R2-1).

    Every way back -- Next's and v2's "Bring back", the old app's re-use, restore and rejoin -- stamps a new
    `rejoinedAt`. A copy from before the departure has none, or the one it had: it says active only because it
    was loaded before the person left. The status is no R field, so the old-copy path kept the phone's
    "active"; and on a write without base and touched the merge carried the departure's own fields into the
    old copy, which made it a correction, stamped above the departure and applied. Either way a crew manager's
    phone number, put right offline, brought a driver marked left back on, login and all."""
    return (isinstance(stored, dict) and isinstance(data, dict) and not stored.get("_deleted")
            and not data.get("_deleted") and stored.get("status") in ("left", "archived")
            and data.get("status") not in ("left", "archived")
            and not (data.get("rejoinedAt") and data.get("rejoinedAt") != stored.get("rejoinedAt")))


def _other_live_crew(c, uid, rid):
    """Whether a crew record other than `rid`, and not left, archived or deleted, names login `uid`.

    Read on the writer's connection, so a record written earlier in the same push counts; `rid`'s own
    stored copy does not, as the write being judged replaces it."""
    for raw, in c.execute("SELECT data FROM records WHERE store='drivers' AND id<>? AND %s(data, ?)>0" % _find(c),
                          (rid or "", json.dumps(uid))).fetchall():          # as _crew_record_for: the rule is below
        try:
            d = json.loads(raw)
        except Exception:
            continue
        if (isinstance(d, dict) and d.get("userId") == uid and not d.get("_deleted")
                and d.get("status") not in ("left", "archived")):
            return True
    return False


def _sync_disabled_login(c, crew):
    """Keep a crew member's login in step with their crew-bank record.

    Marking someone left or archived only changed the crew record, so the person
    kept a working PIN and full sync access. A login whose crew record is left,
    archived or deleted is now refused; setting them active again restores it.

    Only a driver's or a conductor's login is ever switched off. This used to
    switch off whatever login the record named, so one crew record naming the
    owner, marked left, locked the owner out, and a restart kept it that way
    (server-bugs report, S1). The drivers guard now refuses such a record; this
    is the same rule for the ones already stored.

    And a login another live crew record names stays on, as it does at a cold
    start (rebuild_disabled_logins). A rehire gets a new record and the old one
    stays, marked left; any edit to the old one (a note, "Take back again?")
    switched the rehired driver off, open session and all, until the next
    restart (server-bugs report, M2)."""
    uid = crew.get("userId")
    if not uid:
        return
    if crew.get("_deleted") or crew.get("status") in ("left", "archived"):
        row = c.execute("SELECT role FROM users WHERE id=?", (uid,)).fetchone()
        if row and row[0] in CREW_ROLES and not _other_live_crew(c, uid, crew.get("id")):
            c.execute("INSERT INTO disabledlogins(id,at) VALUES(?,?) "
                      "ON CONFLICT(id) DO UPDATE SET at=excluded.at", (uid, now_ms()))
    else:
        c.execute("DELETE FROM disabledlogins WHERE id=?", (uid,))


def rebuild_disabled_logins():
    """Derive the disabled list from every crew record, once per process, so crew
    who left before this rule existed are covered too.

    Written as a diff against the table, not one statement per crew member: the
    database is a network hop away, and a statement per driver on every cold start
    added tens of seconds before the first login could be answered. Normally this
    is two reads and no writes."""
    with _lock:
        c = db()
        want, keep = set(), set()
        for raw, in c.execute("SELECT %s FROM records WHERE store='drivers'" % _no_photos(c)).fetchall():
            try:
                d = json.loads(raw)
            except Exception:
                continue
            if not isinstance(d, dict) or not d.get("userId"):
                continue
            if d.get("_deleted") or d.get("status") in ("left", "archived"):
                want.add(d["userId"])
            else:
                keep.add(d["userId"])
        # A login linked to any live crew record stays on (a rehire's new record).
        want -= keep
        # And only a crew login is ever switched off, as in _sync_disabled_login: a record the bug let in,
        # naming the owner and marked left, must not lock the owner out again at every cold start (S1).
        want &= {r[0] for r in c.execute(
            "SELECT id FROM users WHERE role IN ('driver','conductor')").fetchall()}
        have = {r[0] for r in c.execute("SELECT id FROM disabledlogins").fetchall()}
        now = now_ms()
        for uid in want - have:
            c.execute("INSERT INTO disabledlogins(id,at) VALUES(?,?) ON CONFLICT(id) DO NOTHING", (uid, now))
        for uid in (have - want) & keep:
            c.execute("DELETE FROM disabledlogins WHERE id=?", (uid,))
        c.commit()
        c.close()


def login_disabled(user_id):
    c = db()
    row = c.execute("SELECT 1 FROM disabledlogins WHERE id=?", (user_id,)).fetchone()
    c.close()
    return bool(row)


_UNSAFE_ID = re.compile(r"[<>\"'`&\x00-\x1f]")
# Half of a UTF-16 surrogate pair. JSON can carry one ("\ud83d"), Python reads it into a str, and then
# neither database driver can encode that str to UTF-8.
_LONE_SURROGATE = re.compile("[\ud800-\udfff]")
# The largest value the BIGINT columns (updatedAt, rev) hold. SQLite raised OverflowError past it.
_BIGINT_MAX = 2 ** 63 - 1


def _text_dirty(s):
    """Whether the string `s` holds a NUL or half a surrogate pair: text Postgres refuses, as a
    column value and inside jsonb alike."""
    return "\x00" in s or (not s.isascii() and _LONE_SURROGATE.search(s) is not None)


def _text_ok(v):
    """A non-empty string that both databases can store as text: no NUL, which Postgres text refuses,
    and no half surrogate pair, which neither driver can encode."""
    return isinstance(v, str) and bool(v) and not _text_dirty(v)


def _scrub(data):
    """Clean every string inside `data` in place, keys as well as values: each NUL removed and each
    half of a surrogate pair made U+FFFD. True when anything was changed.

    A whole emoji is one character by the time json.loads has read it, so only a half is touched."""
    changed = False
    todo = [data] if isinstance(data, (dict, list)) else []
    while todo:                  # a loop, not recursion: nesting depth is the sender's choice
        x = todo.pop()
        if isinstance(x, dict):
            if any(isinstance(k, str) and _text_dirty(k) for k in x):
                items = [(_clean_text(k) if isinstance(k, str) else k, v) for k, v in x.items()]
                x.clear()
                x.update(items)  # two keys that clean to one: the later wins, as a repeated key in JSON does
                changed = True
            slots = list(x.items())
        else:
            slots = list(enumerate(x))
        for k, v in slots:
            if isinstance(v, str):
                if _text_dirty(v):
                    x[k] = _clean_text(v)
                    changed = True
            elif isinstance(v, (dict, list)):
                todo.append(v)
    return changed


def _clean_text(s):
    return _LONE_SURROGATE.sub("\ufffd", s.replace("\x00", ""))


def _stamp(v):
    """A pushed `updatedAt` as whole milliseconds, or None when it is not a number the column can hold.
    Absent is 0, as it always was. A device writes Date.now(), so anything else came from a broken or
    hand-made client: a string, a boolean, 1e400 (infinity once read) or -1e30 used to raise out of
    push() and fail the whole batch."""
    if v is None:
        return 0
    if isinstance(v, bool) or not isinstance(v, (int, float)):
        return None
    if isinstance(v, float) and not math.isfinite(v):
        return None
    v = int(v)
    return v if -_BIGINT_MAX <= v <= _BIGINT_MAX else None


def _has_nonfinite(v):
    """True when `v` holds NaN or an infinity anywhere inside it. JSON has no way to write either:
    json.dumps writes a bare NaN that no browser parses, and Postgres jsonb refuses the row."""
    todo = [v]
    while todo:                  # a loop, not recursion: nesting depth is the sender's choice
        x = todo.pop()
        if isinstance(x, float):
            if not math.isfinite(x):
                return True
        elif isinstance(x, dict):
            todo.extend(x.values())
        elif isinstance(x, list):
            todo.extend(x)
    return False


def _shape_problem(r):
    """Why a pushed record cannot even be read, or None. Checked before anything else touches it."""
    if not isinstance(r, dict):
        return "record must be an object"
    if not _text_ok(r.get("store")):
        return "record store must be a store name"
    if not _text_ok(r.get("id")):
        return "record id must be text"
    if _stamp(r.get("updatedAt")) is None:
        return "record updatedAt must be a time in milliseconds"
    # Here, not only in push()'s checks for a signed-in sender: /admin/import pushes with no sender,
    # and stored a list, a string, a number or null as sent. own_row_ok and member_row_ok, the backstop
    # on what each login is sent, have no field to read in one, so they let it through (V2's report).
    if not isinstance(r.get("data"), dict):
        return "record data must be an object"
    # _body() refuses a bare NaN or Infinity, but a number too large for a float (1e400) still
    # reads as infinity, and push() has callers other than /push (server-bugs report, C2).
    if _has_nonfinite(r.get("data")):
        return "record data has a number that is not finite"
    return None


# --- change log (docs/v2/plan/saathi-next-changelog-ui.md) ---------------------------------------------------
# `usage` is screen-open counting, thousands of rows a day and not a change to the business; the stores the server
# alone writes are never pushed by a person.
CHANGELOG_SKIP = frozenset({"usage"}) | frozenset(SERVER_INGEST_ONLY)
# Stores that are a log already: a new check-in, seat, stock entry, stop, gate check or bus on tonight's list says who
# wrote it and when, and nothing stood there before. A hundred check-ins a day would bury the changes. A change or
# removal of one is logged (a gate check's once it has been sent, see _cl_filling). And a login: the request that makes
# it has its own line (_log_login), and the apps send its record besides.
CHANGELOG_NO_ADD = frozenset({"attendance", "dutylog", "nightlist", "gatechecks", "ledger", "triplog", "users",
                              "hazri"})         # a mark is a log already; a changed one writes its own line (push)
CHANGELOG_DAYS = int(os.environ.get("CHANGELOG_DAYS", "365"))
# Kept with no time limit, as the fills themselves are: a corrected figure can be questioned long afterwards.
CHANGELOG_FOREVER = ("fuel", "def")
CHANGELOG_SWEEP = 5000                   # how many lines past their time one read removes
# No app writes a PIN into a record. If somebody does it by hand, the log does not repeat it.
# Nor what the server itself writes beside a policy: who entered it and when is the line, and `numberKey` its number again.
# `odoFix` says again what the line's own readings say, and `stopsRemoved` what the shorter list of stops does.
_CL_SKIP_KEYS = (frozenset({"updatedAt", "rev", "id", "pin", "salt", "pin_hash", "token", "odoFix", "stopsRemoved",
                            "numberKey", "enteredBy", "enteredAt", "changedBy", "changedAt"})
                 | frozenset(k for ks in _SERVER_ONLY.values() for k in ks))
# What a line is about, kept with every line: an edit names only the fields that moved, and by the time the log is read
# the record may be gone, or never have reached the phone that reads it. A store not named here is known by its name.
_CL_ABOUT = {
    "fuel": ("busId", "at"), "def": ("busId", "at"), "trips": ("busId", "startedAt"), "breakdowns": ("busId", "at"),
    "jobcards": ("busId", "problem"), "driverreports": ("busId", "problem"), "gatechecks": ("busId", "date"),
    "claims": ("busId",), "components": ("label", "kind", "busId"), "incidents": ("driverId", "busId", "at"),
    "policies": ("busId", "number"), "claimnotes": ("incidentId",),
    "crewnotes": ("crewId",), "attendance": ("userId", "at"), "dutylog": ("crewName", "regNo"), "nightlist": ("date",),
    "triplog": ("busId", "day"), "ledger": ("partId",), "purchases": ("billNo", "supplier", "at"),
    "gatepasses": ("no", "unitName"), "audits": ("at",),
    "hazri": ("crewId", "date"),
}
# Objects whose parts are looked at one by one: "Papers: changed" would not say that a licence's date was moved.
_CL_OPEN = {"buses": ("docs",), "drivers": ("docs",), "gatechecks": ("items",), "nightlist": ("buses",)}
# ...and where a part that was not there before is no change but the filling in of a list.
_CL_OPEN_FILLS = frozenset({"gatechecks", "nightlist"})
# What an entry of a list keeps in the log: what tells it apart for a person.
_CL_ITEM = ("userId", "partId", "partName", "name", "title", "label", "type", "cat", "mode", "qty", "amount", "cost",
            "status", "busId", "from", "to")
_CL_ITEMS_MAX = 6


def _cl_clip(v):
    """A value as the log keeps it: a photo is named, long text is cut, and of an object only that there is one."""
    if isinstance(v, str):
        if v.startswith("data:"):
            return "(photo)"
        return v if len(v) <= 200 else v[:200] + "\u2026"
    return "(changed)" if isinstance(v, (list, dict)) else v


def _cl_item(x):
    if not isinstance(x, dict):
        return _cl_clip(x)
    kept = {k: _cl_clip(x[k]) for k in _CL_ITEM if isinstance(x.get(k), (str, int, float)) and x[k] != ""}
    return kept or "(changed)"


def _cl_list(items):
    """Up to six entries of a list, then how many more there were, as a number."""
    kept = [_cl_item(x) for x in items[:_CL_ITEMS_MAX]]
    return kept + [len(items) - _CL_ITEMS_MAX] if len(items) > _CL_ITEMS_MAX else kept


def _cl_same(a, b):
    return json.dumps(a, sort_keys=True, default=str) == json.dumps(b, sort_keys=True, default=str)


def _cl_pair(a, b):
    """[was, now] as the log keeps it. Of two lists, only what each has and the other has not."""
    if not isinstance(a, list) and not isinstance(b, list):
        return [_cl_clip(a), _cl_clip(b)]
    # Counted, not looked for one by one: this runs under _lock, and two lists of 7,000 texts took a minute.
    texts = lambda v: [json.dumps(x, sort_keys=True, default=str) for x in v] if isinstance(v, list) else []

    def only(v, mine, others):
        there, out = collections.Counter(others), []
        for x, k in zip(v if isinstance(v, list) else [], mine):
            if there[k]:
                there[k] -= 1
            else:
                out.append(x)
        return out
    was, now = texts(a), texts(b)
    gone, come = only(a, was, now), only(b, now, was)
    if not gone and not come and isinstance(a, list) and isinstance(b, list):
        return ["(changed)", "(changed)"]                       # the same entries in another order
    return [_cl_list(gone), _cl_list(come)]


def _cl_parts(v):
    """An object's parts by their names. A bus's papers are a list: by their type."""
    if isinstance(v, dict):
        return {str(k): x for k, x in v.items()}
    out = {}
    for i, x in enumerate(v if isinstance(v, list) else []):
        name = str((x.get("type") if isinstance(x, dict) else None) or i + 1)
        out[name + " " + str(i + 1) if name in out else name] = x
    return out


def _cl_open(fields, store, k, a, b):
    """The parts of `k` that moved, each under its own path: "docs/license/expiry". The `at` and `by` inside one say
    what the line says."""
    was, now = _cl_parts(a), _cl_parts(b)
    for name in sorted(set(was) | set(now)):
        x, y = was.get(name), now.get(name)
        if _cl_same(x, y) or (x is None and store in _CL_OPEN_FILLS):
            continue
        if not isinstance(x, dict) and not isinstance(y, dict):
            fields[k + "/" + name] = [_cl_clip(x), _cl_clip(y)]
            continue
        x, y = x if isinstance(x, dict) else {}, y if isinstance(y, dict) else {}
        for f in sorted((set(x) | set(y)) - {"at", "by", "type"}):
            if not _cl_same(x.get(f), y.get(f)):
                fields[k + "/" + name + "/" + str(f)] = [_cl_clip(x.get(f)), _cl_clip(y.get(f))]


def _cl_reworks(card):
    """A job card as the log reads it: of the times it was sent back, the reasons. When, by whom and what was closed until
    then are on the same line already."""
    if "reworks" not in card:
        return card
    why = [e["reason"] for e in _rounds(card) if e.get("reason")]
    return dict({k: v for k, v in card.items() if k != "reworks"}, **({"reworks": why} if why else {}))


def _cl_away(d):
    """An Inbox row put away as the log reads it: away or back, and until when. What it is about is in the line's `about`."""
    return {k: d[k] for k in ("state", "until") if k in d} if str(d.get("key")).startswith(_AWAY) else d


# The stores whose records the log reads in a shorter form.
_CL_READ = {"jobcards": _cl_reworks, "meta": _cl_away}
# A store's own server stamps: a go or a hold reads the board again (crew-hazri-contract.md §8), and nobody made that.
_CL_SKIP_STORE = {"gatechecks": frozenset(hazri_close.GATE_STAMPS)}


def changelog_entry(existing, data, store=None):
    """(action, fields) for one accepted write, or None when nothing a person would call a change moved.

    A new record keeps its values as [null, now]. A deleted one keeps what it held as [was, null], a restored one what
    it holds again: "Deleted" alone would not say which fill, or how many litres. At most 30 such fields; those that
    really moved are all there."""
    if not isinstance(data, dict):
        return None
    old = existing if isinstance(existing, dict) else None
    if store in _CL_READ:
        old, data = old and _CL_READ[store](old), _CL_READ[store](data)
    if data.get("_deleted") and (old is None or old.get("_deleted")):
        return None                     # gone before anybody else saw it, or gone already
    skip = _CL_SKIP_KEYS | _CL_SKIP_STORE.get(store, frozenset())
    named = lambda d: set(k for k in d if k not in skip and not str(k).startswith("_"))
    if old is None:
        return ("add", {k: _cl_pair(None, data[k]) for k in
                        [k for k in sorted(named(data)) if data[k] not in (None, "", [], {})][:30]})
    was_del, now_del = bool(old.get("_deleted")), bool(data.get("_deleted"))
    fields = {}
    for k in sorted(named(data) | named(old)):
        a, b = old.get(k), data.get(k)
        if _cl_same(a, b):
            continue
        if k in _CL_OPEN.get(store, ()):
            _cl_open(fields, store, k, a, b)
        else:
            fields[k] = _cl_pair(a, b)
    if was_del == now_del:
        return ("edit", fields) if fields else None
    held = old if now_del else data
    for k in [k for k in sorted(named(held)) if k not in fields and held[k] not in (None, "", [], {})][:30]:
        fields[k] = _cl_pair(held[k], None) if now_del else _cl_pair(None, held[k])
    return ("delete" if now_del else "restore", fields)


def _cl_about(store, existing, data):
    if store == "meta" and str(data.get("key")).startswith(_AWAY):
        return _away_about(data)
    out, old = {}, existing if isinstance(existing, dict) else {}
    for k in _CL_ABOUT.get(store, ("name", "regNo")):
        v = data.get(k)
        v = old.get(k) if v in (None, "") else v
        if isinstance(v, str) and v and not v.startswith("data:"):
            out[k] = v[:80]
        elif isinstance(v, (int, float)) and not isinstance(v, bool):
            out[k] = v
    return out


def _cl_filling(store, existing):
    """A gate check while its driver is still filling it in: every item is a save of its own, and none was there
    before."""
    return store == "gatechecks" and isinstance(existing, dict) and existing.get("status") in (None, "", "open")


def _log_line(actor, store, rid, action, about, fields):
    """One line of the log. The name too, as it is now: a login can be renamed or deleted, and the line stays."""
    # Plain ASCII, as records are stored: half an emoji in an old record is no text a database takes, and it cost every
    # line of the request.
    text = lambda v: json.dumps(v, default=str, separators=(",", ":"))
    # 16 hex digits, not a whole uuid: the id stands in the row and in its index, and there are a few hundred a day.
    return ("cl-" + uuid.uuid4().hex[:16], now_ms(), store, str(rid), action, actor.get("id"), actor.get("name"),
            actor.get("role"), text(about), text(fields))


def _log_change(lines, store, rid, existing, data, actor):
    """Add to `lines` the line of one accepted write, if it is a change (push). The log never costs anybody their work:
    a record no line can be made of is stored all the same, and the server's own log says so."""
    try:
        if not actor or store in CHANGELOG_SKIP or _cl_filling(store, existing):
            return
        e = changelog_entry(existing, data, store)
        if e is None or (e[0] == "add" and store in CHANGELOG_NO_ADD):
            return
        fields = {str(k)[:80]: e[1][k] for k in list(e[1])[:200]}
        lines.append(_log_line(actor, store, rid, e[0], _cl_about(store, existing, data), fields))
    except Exception as x:
        print("change log: no line for %s/%s: %s" % (store, rid, type(x).__name__))


_CL_COLS = "id,at,store,recid,action,byid,byname,role,about,fields"


def _write_log(c, lines):
    """Write the lines of one request, in the transaction of the changes they are about: neither is there without the
    other. But the log never costs anybody their work: on Postgres a statement that fails takes the whole transaction
    with it, so these stand behind a savepoint, and what cannot be written is said in the server's own log."""
    if not lines:
        return
    stmts = []
    for i in range(0, len(lines), 90):                  # one statement for many: a phone back from a dead spot sends 400
        some = lines[i:i + 90]
        stmts.append(("INSERT INTO changelog(" + _CL_COLS + ") VALUES " +
                      ",".join(["(?,?,?,?,?,?,?,?,?,?)"] * len(some)), tuple(v for line in some for v in line)))
    try:
        if isinstance(c, _PgConn):
            c.aside(stmts)
        else:
            for sql, params in stmts:
                c.execute(sql, params)
    except Exception as e:
        print("change log: %d line(s) not written: %s" % (len(lines), _redact(e)))


def _log_login(c, actor, uid, action, name, fields=None, pin=False):
    """A login made, renamed or removed, or given a new PIN: requests of their own, not pushes, and exactly what the
    owner would look for. That a PIN is new is all the log knows of it."""
    if actor:
        _write_log(c, [_log_line(actor, "users", uid, action, {"name": name},
                                 {"pin": [None, "(changed)"]} if pin else fields)])


def _changelog_table(c):
    """The log's table: one row per accepted change a person made, written in the same commit as the change. A table of
    its own, not a `records` store, so /pull never sends it and no phone keeps a copy; the owner reads it through
    GET /changelog. Two containers starting at once can collide here, so nothing in it may stop a start."""
    def done(sql, quiet=False):
        try:
            c.execute(sql)
            c.commit()
            return True
        except Exception as e:
            if not quiet:
                print("change log table: %s" % type(e).__name__)
            return False
    done("CREATE TABLE IF NOT EXISTS changelog(id TEXT PRIMARY KEY, at BIGINT, store TEXT, recid TEXT, action TEXT, "
         "byid TEXT, byname TEXT, role TEXT, about TEXT, fields TEXT)")
    if not done("SELECT byname,about FROM changelog LIMIT 0", quiet=True):      # made by the first draft of this
        done("ALTER TABLE changelog ADD COLUMN byname TEXT")
        done("ALTER TABLE changelog ADD COLUMN about TEXT")
    done("CREATE INDEX IF NOT EXISTS changelog_at ON changelog(at)")
    done("CREATE INDEX IF NOT EXISTS changelog_rec ON changelog(store, recid)")


# Every table this server makes, the bus timing's from its own module.
_OWN_TABLES = ("records", "users", "sys", "pushsubs", "alertsubs", "gpslive", "loginfails", "disabledlogins", "aiusage",
               "ratelimit", "changelog") + bustime_store.TABLES + bus_track.TABLES


def _close_tables(c):
    """Supabase serves every table without row level security at a web address of its own, to read and to write, for whoever
    holds the project's public key. This server is the only door there should be: its own login passes the rule by, and no
    policy lets anybody else in. A table is closed once and stays so; one that cannot be had within two seconds is left
    for the next start, since a start must not wait for it and nobody's saving should stand behind it."""
    if not isinstance(c, _PgConn):
        return
    try:
        rows = c.execute("SELECT relname FROM pg_class WHERE relnamespace = current_schema()::regnamespace AND relkind = 'r' "
                         "AND NOT relrowsecurity AND relname = ANY(?)", (list(_OWN_TABLES),)).fetchall()
        c.commit()
    except Exception as e:
        print("tables not looked at: %s" % type(e).__name__)
        return
    for (name,) in rows:
        try:
            c.execute("SET LOCAL lock_timeout = '2s'")
            c.execute("ALTER TABLE %s ENABLE ROW LEVEL SECURITY" % name)
            c.commit()
            print("table %s: closed to the database's own web address" % name)
        except Exception as e:
            print("table %s: not closed yet (%s)" % (name, type(e).__name__))


def read_changelog(store=None, rid=None, by=None, before=None, limit=200, last=None, but=None):
    """Newest first. Diesel and AdBlue have no time limit; the rest stay CHANGELOG_DAYS, and what is older is swept
    here. `since`: when the oldest change still kept was made, or None while there is none.

    `store` is one store or several with commas between; `but` leaves those named out (the sheet's "Other").
    The next page is asked with `before` and `last`, the time and the id of the last row shown: one save can carry many
    records, and they share a millisecond."""
    limit = max(1, min(int(limit or 200), 500))
    cutoff = now_ms() - CHANGELOG_DAYS * 86400000
    ever = "store IN (" + ",".join("?" * len(CHANGELOG_FOREVER)) + ")"
    where, args = ["(at >= ? OR " + ever + ")"], [cutoff] + list(CHANGELOG_FOREVER)
    for names, word in ((store, "IN"), (but, "NOT IN")):
        names = [x for x in str(names or "").split(",") if x][:60]
        if names:
            where.append("store " + word + " (" + ",".join("?" * len(names)) + ")"); args += names
    if store and rid:
        where.append("recid = ?"); args.append(str(rid))
    if by:
        where.append("byid = ?"); args.append(by)
    if before and last:
        where.append("(at < ? OR (at = ? AND id < ?))"); args += [int(before), int(before), str(last)]
    elif before:
        where.append("at < ?"); args.append(int(before))
    with _lock:
        c = db()
        rows = c.execute("SELECT " + _CL_COLS + " FROM changelog WHERE " + " AND ".join(where) +
                         " ORDER BY at DESC, id DESC LIMIT ?", tuple(args + [limit + 1])).fetchall()
        first = c.execute("SELECT MIN(at) FROM changelog WHERE (at >= ? OR " + ever + ")",
                          tuple([cutoff] + list(CHANGELOG_FOREVER))).fetchone()
        over = " FROM changelog WHERE at < ? AND NOT " + ever
        stale = tuple([cutoff] + list(CHANGELOG_FOREVER))
        if c.execute("SELECT 1" + over + " LIMIT 1", stale).fetchone():
            c.execute("DELETE FROM changelog WHERE id IN (SELECT id" + over + " LIMIT ?)", stale + (CHANGELOG_SWEEP,))
            c.commit()
        c.close()
    out = []
    for r in rows[:limit]:
        said = []
        for text in r[8:10]:
            try:
                said.append(json.loads(text or "{}"))
            except Exception:
                said.append({})
        out.append({"id": r[0], "at": r[1], "store": r[2], "recId": r[3], "action": r[4], "by": r[5], "byName": r[6],
                    "byRole": r[7], "about": said[0], "fields": said[1]})
    return {"rows": out, "more": len(rows) > limit, "since": first[0] if first else None}


def _stale_refusal(store, rid, row, actor=None):
    """The refusal of a write that lost to the stored `row` (updatedAt, data, rev). `actor`, for a login not sent
    this store whole: the stored copy goes with it as /pull would send it to them."""
    entry = {"store": store, "id": rid, "reason": "stale"}
    stored = row[1] if row is not None else None
    if stored is not None and len(stored) <= STALE_COPY_MAX_BYTES:
        # Sent so the client can re-apply on top of it without a
        # second round trip — and so the fix is correct even when a
        # rev was skipped, which is why contract §9(d) can hand the
        # rev collision over instead of blocking on it.
        try:
            copy = {"store": store, "id": rid, "data": json.loads(stored)}
            copy = redact_for(actor, copy) if actor else copy
            if copy:
                entry["server"] = {"data": copy["data"], "updatedAt": row[0], "rev": row[2]}
        except Exception:
            pass          # an unparseable stored row is still a refusal
    # Omitted above the cap so one stale job card carrying inline
    # photos as `data:` URLs cannot turn a refusal into a 6 MiB
    # response. The client defers the key a tick and lets the next
    # /pull deliver the copy instead.
    return entry


# ---- the crew hazri: the night's end, and the month (crew-hazri-contract.md §9, §10) -----------------------------
# Production runs no process at 06:00, so a night is stored by the first request after it that needs it, and in push()
# before any record is applied: a board change that arrives at 06:00:30 does not move the night that has ended.
_hazri_memo = hazri_close.Memo()            # one for the container


class _HazriSrc:
    """hazri_close's `src` over the connection `over`. Its statements go past _PgConn.execute, which ends the whole
    transaction when one fails: the caller's writes would go with it, where close_due's savepoint is to undo only
    its own."""

    def __init__(self, over):
        self.over, self.rev = over, None

    def execute(self, sql, params=()):
        if isinstance(self.over, _PgConn):
            return self.over._run(sql.replace("?", "%s"), params)
        return self.over.execute(sql, params)

    def first_night(self):
        return _hazri_first(self)

    def set_first_night(self, night):
        self.execute("INSERT INTO sys(k,v) VALUES('hazriFirstNight',?) ON CONFLICT(k) DO NOTHING", (night,))
        return self.first_night()

    def lock(self):
        """The writers' lock: _base_rev, on Postgres an advisory lock held to the end of the transaction. Its rev is
        the base of every night written under it, so none takes a rev another row holds (server-bugs D4)."""
        self.rev = _base_rev(self)

    def last_stored(self):
        top = self.execute("SELECT MAX(id) FROM records WHERE store='hazri' AND id LIKE ?", ("hn-%",)).fetchone()[0]
        return top[3:] if top else None

    def exists(self, night):
        return bool(self.execute("SELECT 1 FROM records WHERE store='hazri' AND id=?", ("hn-" + night,)).fetchone())

    # By the primary key's range: a night's id is hn- and a date of fixed width, so the ids sort as the nights do.
    def stored_count(self, first, last):
        return self.execute("SELECT COUNT(*) FROM records WHERE store='hazri' AND id>=? AND id<=?",
                            ("hn-" + first, "hn-" + last)).fetchone()[0]

    def stored_nights(self, first, last):
        return [r[0][3:] for r in self.execute("SELECT id FROM records WHERE store='hazri' AND id>=? AND id<=?",
                                               ("hn-" + first, "hn-" + last)).fetchall()]

    def write(self, night, record):
        if self.rev is None:
            raise RuntimeError("a night is stored only under the writers' lock")
        self.rev = _upsert_record(self, "hazri", record["id"], record, record["storedAt"], self.rev)

    def _list(self, store, where="", args=()):
        return list(_store_rows(self, store, where, args, photos=False).values())

    def crew(self):
        return self._list("drivers")

    def logins(self):
        return {uid: role for uid, role in self.execute("SELECT id,role FROM users").fetchall()}

    def buses(self):
        return self._list("buses")

    def nightlist(self, night):
        return _store_row(self, "nightlist", "nl-" + night)

    def checks(self, night):
        # by the row's stamp, an hour to spare for a phone's clock; hazri_close keeps those of this night
        return self._list("gatechecks", "updatedAt>=?", (hazri_rules.night_start(night) - 3600000,))

    def entries(self, night):
        return _hazri_entries(self, night)


def _hazri_sound(e):
    """Whether the rules can read a stored entry. The guard lets no other in; one edited by hand is left out, where
    it would otherwise raise for every mark of its night and keep the night from being stored."""
    over = e.get("over") or []
    return (e.get("mark") in hazri_rules.MARKS + ("clear", None)
            and all(isinstance(e.get(k), (str, type(None))) for k in ("crewId", "item"))
            and isinstance(over, list) and all(isinstance(i, str) for i in over))


def _hazri_entries(c, night):
    rows = _store_rows(c, "hazri", "id LIKE ?", ("hz-%s-%%" % night,))
    return [e for e in rows.values() if _hazri_sound(e)]


def _hazri_first(c):
    """The first night the hazri is kept for, or None until a request has set it."""
    told = os.environ.get("HAZRI_FIRST_NIGHT", "").strip()
    if hazri_rules.is_day(told):
        return told
    row = c.execute("SELECT v FROM sys WHERE k='hazriFirstNight'").fetchone()
    return row[0] if row else None


def _hazri_read(c):
    """What hazri_rules.guard_entry asks of the store."""
    def read(kind, key):
        if kind == "night":
            return _store_row(c, "hazri", "hn-" + key)
        if kind == "month":
            return _store_row(c, "hazri", "hm-" + key)
        if kind == "entries":
            return _hazri_entries(c, key)
        if kind == "crew":
            return _crew_by_id(c, key)
        return _hazri_first(c)
    return read


def _hazri_due():
    """Whether this container has anything to ask about: a comparison in memory, for every request after the first."""
    now = now_ms()
    due = hazri_rules.add_nights(hazri_rules.night_of(now), -1)
    return now >= _hazri_memo.wait_until and not (_hazri_memo.done and _hazri_memo.done >= due)


def _hazri_close(c):
    """Store the nights that have ended, inside the transaction open on `c`, behind a savepoint. True when some were,
    which took revs. It never raises for a night that cannot be stored: only the kind of error is logged, since a
    database quotes the row in its message."""
    if not _hazri_due():
        return False
    memo, before = _hazri_memo, _hazri_memo.done
    src = _HazriSrc(c)
    stored, failed = [], None
    try:
        src.execute("SAVEPOINT hazri")
        stored, failed = hazri_close.close_due(src, now_ms(), memo)
        if failed:
            src.execute("ROLLBACK TO SAVEPOINT hazri")
        src.execute("RELEASE SAVEPOINT hazri")
    except Exception as e:
        failed, memo.wait_until = type(e).__name__, now_ms() + 60000
    if stored or failed:
        # The caller's transaction may still roll back: remember only what a later read finds stored.
        memo.done = before
    if failed:
        print("hazri: a night was not stored: %s" % failed)
    return bool(stored) and not failed


def _hazri_close_now():
    """_hazri_close for a request with no transaction open. It costs the request nothing, its answer included."""
    if not _hazri_due():
        return
    try:
        with _lock:
            c = db()
            _hazri_close(c)
            c.commit()
            c.close()
    except Exception as e:
        print("hazri: a night was not stored: %s" % type(e).__name__)


def _hazri_health():
    try:
        with _lock:
            c = db()
            out = hazri_close.health(_HazriSrc(c), now_ms())
            c.close()
        return out
    except Exception as e:
        return {"ok": False, "error": type(e).__name__}


def _hazri_month_rows(c, ym):
    """(id, data, updatedAt, rev) of everything stored for a month, by the id alone: never through the send window."""
    hn, hz, hm = hazri_month.month_ranges(ym)
    return [(rid, d, u, rv) for rid, d, u, rv in (
        (r[0], json.loads(r[1]), r[2], r[3]) for r in c.execute(
            "SELECT id,data,updatedAt,rev FROM records WHERE store='hazri' AND (id LIKE ? OR id LIKE ? OR id=?) "
            "ORDER BY id", (hn, hz, hm)).fetchall()) if not d.get("_deleted")]


def hazri_month_read(ym):
    """The answer of GET /hazri/month."""
    if not hazri_month.is_month(ym):
        return 400, {"error": "bad_month"}
    with _lock:
        c = db()
        first = _hazri_first(c)
        records = [{"store": "hazri", "id": rid, "data": d, "updatedAt": u, "rev": rv}
                   for rid, d, u, rv in _hazri_month_rows(c, ym)]
        c.close()
    return 200, {"month": ym, "firstNight": first, "records": records, "serverTime": now_ms()}


def hazri_close_month(ym, actor):
    """The answer of POST /hazri/close: judged and written under the writers' lock, so a month is closed once."""
    _hazri_close_now()
    if not hazri_month.is_month(ym):
        return 400, {"error": "bad_month"}
    with _lock:
        c = db()
        rev = _base_rev(c)
        nights, entries, existing = {}, {}, None
        for rid, d, _u, _rv in _hazri_month_rows(c, ym):
            if rid.startswith("hm-"):
                existing = d
            elif rid.startswith("hn-"):
                nights[rid[3:]] = d
            elif _hazri_sound(d):
                entries.setdefault(rid[3:13], []).append(d)
        now = now_ms()
        code, body, record = hazri_month.close_month(ym, now, _hazri_first(c), nights, entries, existing, actor)
        if code == 200:
            if not body["already"]:
                _upsert_record(c, "hazri", record["id"], record, now, rev)
            u, rv = c.execute("SELECT updatedAt,rev FROM records WHERE store='hazri' AND id=?",
                              (record["id"],)).fetchone()
            body["record"] = {"store": "hazri", "id": record["id"], "data": record, "updatedAt": u, "rev": rv}
        c.commit()
        c.close()
    return code, body


def _hazri_change_line(c, lines, rid, data, actor):
    """The log's line for a change to a night that has ended (hazri_rules §5 #14): the mark that stood, the new one
    and the reason. And for a mark that reached the server after the night ended, taken by answering its `late:` item:
    that asks no reason, and of all the answers it alone can set any mark on any bus, so without a line a stored mark
    would move with nothing in the owner's log (review authorization-1). Asked before the entry is stored, so that
    "before" is without it. The log costs nobody their mark."""
    taken = (not data.get("reason") and data.get("mark") is not None
             and str(data.get("item") or "").startswith("late:"))
    if ((not data.get("reason") and not taken) or data.get("afterClose")
            or data["receivedAt"] < hazri_rules.night_end(data["night"])):
        return
    try:
        read, night, crew = _hazri_read(c), data["night"], data.get("crewId")
        stored, was = read("night", night), {}
        if stored:
            now = hazri_rules.settle(stored, read("entries", night), read("month", night[:7]), data["receivedAt"])
            was = now["people"].get(crew) or {}
        if taken and (was.get("mark"), was.get("busId")) == (data["mark"], data.get("busId")):
            return                                      # it said what already stood
        fields = {"mark": [was.get("mark"), data.get("mark")]}
        if was.get("mark") == data.get("mark") == "duty":
            fields["busId"] = [was.get("busId"), data.get("busId")]      # On duty to On duty says only with the bus
        if data.get("reason"):
            fields["reason"] = [None, data["reason"]]
        lines.append(_log_line(actor, "hazri", rid, "change", {"crewId": crew, "date": night}, fields))
    except Exception as e:
        print("change log: no line for hazri/%s: %s" % (rid, type(e).__name__))


def push(records, actor=None):
    """Apply pushed records. When `actor` (the authenticated user) is given, enforce
    the write matrix and stamp immutable server-truth provenance (_by/_byRole/_org)
    that the client cannot set — so attribution and tenant scope come from the token,
    not the request body. Returns applied + rejected counts, and `refused`: one {store,id,reason} per
    record that was turned away. The counts alone were only ever enough because
    the client pushed a single record per request and could infer which one it
    was. Naming them lets it push the whole batch in one request and still
    quarantine exactly the record the server objected to. And `same`, only when there is one: a record that is the
    stored one but for a later stamp of its own, with the stamp it is stored under (contract 2.2)."""
    with _lock:
        c = db()
        _heard_again(c)
        rev = _base_rev(c)
        if _hazri_close(c):          # before any record: the night that ended is stored as it stood
            rev = _base_rev(c)
        applied = 0
        rejected = 0
        refused = []
        same = []
        moves = []            # (partId, was, now) — logged once the batch is known
        lines = []            # of the change log, written once for the whole batch
        # A policy tombstone names the term that replaces it, and the guard reads that term from the table (insurance_rules).
        # So it is judged after the rest of the batch has been applied: a replacement then counts only if push() really
        # stored it, whatever it had to pass first (id match, redacted copy, role, the guard). Judging it on a copy of the
        # batch's own record would have to repeat those checks, and a copy that is refused vouched for the delete (task R1
        # review). Order is otherwise the device's.
        def _tomb(r):
            d = r.get("data") if isinstance(r, dict) else None
            return isinstance(d, dict) and r.get("store") == "policies" and bool(d.get("_deleted"))
        records = [r for r in records if not _tomb(r)] + [r for r in records if _tomb(r)]
        applied_ledger = []   # ledger rows this push actually stored
        gate_alerts = []      # gate checks that just went to the office, or were held
        unsafe = []           # drivers' reports that just said the bus is not safe to drive
        # A phone whose counts go by its lines (_count_by_lines): its lines first, with whatever else the push has, then
        # the counts they come to, then its parts.
        fresh, counted = [], []         # the lines this push stored; the counts they moved, for `stockmoves`
        owed, first = {}, {}            # parts still to be stored for their count; counts of parts that are not here yet
        audits = {}                     # shelf counts this push stored
        by_lines = [r for r in records if _goes_by_lines(r)] if actor else []
        own_lines = {str(r["data"].get("partId")) for r in by_lines if r["store"] == "ledger" and isinstance(r.get("data"), dict)}
        if by_lines:
            last = [r for r in by_lines if r["store"] == "parts"]
            records = [r for r in records if not (_goes_by_lines(r) and r["store"] == "parts")] + [_COUNTS] + last
        for r in records:
            if r is _COUNTS:
                _say_counts(fresh, audits)
                owed, first = _count_by_lines(c, fresh, actor) if fresh else ({}, {})
                continue
            # One record the server cannot read is refused on its own, by name. It used to raise here
            # and fail the whole push, and a phone sends a failed batch again on every tick, so that
            # one record blocked everything else in its outbox for good (server-bugs report, C3). A
            # record with no store or id used to be skipped without a word, and the phone took the
            # silence for "landed".
            why = _shape_problem(r)
            if why:
                rejected += 1
                refused.append({"store": r.get("store") if isinstance(r, dict) else None,
                                "id": r.get("id") if isinstance(r, dict) else None, "reason": why})
                continue
            store, rid = r["store"], r["id"]
            upd = _stamp(r.get("updatedAt"))
            part = bool(actor) and not may_write(actor["role"], store) \
                and v2_perms.may_write_insurance_part(actor["role"], store)
            if actor and not part and not may_write(actor["role"], store):
                rejected += 1
                refused.append({"store": store, "id": rid, "reason": "role may not write this store"})
                continue
            data = r.get("data")
            # The record must be an object whose own key is the id that was just
            # authorised. Every device stores a pulled record under its data.id,
            # so an envelope for a fresh id carrying data.id of an existing row
            # let a store or driver login overwrite that row everywhere — past
            # the append-only ledger rule, which only saw the fresh id. And
            # non-object data skipped every rule in _guard_write, then stalled
            # the pull cursor on each device that could not store it.
            if actor:
                why = None
                # Ids end up inside HTML attributes on every device; a quote or
                # angle bracket in one is markup, not a name.
                if not isinstance(rid, str) or len(rid) > 200 or _UNSAFE_ID.search(rid):
                    why = "record id has characters that are not allowed"
                elif not isinstance(data, dict):
                    why = "record data must be an object"
                else:
                    kp = "key" if store == "meta" else "rc" if store == "challans" else "id"
                    if kp not in data:
                        data[kp] = rid
                    elif str(data[kp]) != str(rid):
                        why = "record id does not match its data"
                    elif data.get("_redacted") and not part:      # a part write stores none of the copy
                        why = "record is a redacted copy"
                if why:
                    rejected += 1
                    refused.append({"store": store, "id": rid, "reason": why})
                    continue
            # Overwrite reserved provenance fields from the TOKEN (never trust the
            # body). _by is the trust anchor the Pilferage Radar / audits read.
            if actor and isinstance(data, dict):
                data["_by"] = actor["id"]
                data["_byRole"] = actor["role"]
                data["_org"] = "mahalaxmi"
            # Clamp, do not reject: phone clocks drift, and refusing the write
            # would lose real work. But a date beyond the skew window would make
            # the record permanent under last-write-wins.
            clamped = upd > now_ms() + MAX_FUTURE_SKEW_MS
            if clamped:
                upd = now_ms()
            # Devices order records by data.updatedAt, not the envelope. Clamping
            # only the envelope let a far-future payload make every device ignore
            # the owner's later correction.
            if isinstance(data, dict):
                data["updatedAt"] = upd
            # `rev` comes back with the row because a stale refusal carries it: it
            # is the one ordering fact a client can trust, being issued by the
            # server rather than by a phone's clock. It is never used as a count
            # and never assumed unique -- the cursor 136,050 already exceeds the
            # row count 81,680 (`03 §9.20`) and issue 3's collision window is
            # real -- only as "the server issued this after that".
            row = c.execute("SELECT updatedAt,data,rev," + _HEARD_COL + " FROM records WHERE store=? AND id=?",
                            (store, rid)).fetchone()
            existing = None
            if row is not None:
                try:
                    existing = json.loads(row[1])
                except Exception:
                    existing = None
            # A part of a phone whose counts go by its lines: the number it sends is not read, nor what it costs. It is
            # judged as if what its lines came to stood here already, by the stamp the record had before this push.
            m = None
            if store == "parts" and actor is not None:
                for f in ("countedAt", "madeAt"):           # the server's word, on every write
                    data.pop(f, None)
                    if isinstance(existing, dict) and f in existing:
                        data[f] = existing[f]
                if _goes_by_lines(r) and isinstance(existing, dict) and not existing.get("_deleted"):
                    m = owed.get(rid) or {"before": existing, "now": existing, "stamp": row[0] or 0, "moved": False}
                    existing = m["now"]
                    row = (row[0], _json_text(existing), row[2], row[3])
                    by_line = ("qty",) if m.get("silent") else ("qty", "unitCost")
                    m["sent"], m["off"] = upd, any(abs((_number(data.get(f)) or 0) - (_number(existing.get(f)) or 0)) > 1e-9
                                                   for f in by_line)
                    if m["moved"] or m["off"]:
                        owed[rid] = m               # stored behind the last record, unless this one is
                    for f in by_line + ("countedAt",):
                        if f in existing:
                            data[f] = existing[f]
                        else:
                            data.pop(f, None)
                elif _goes_by_lines(r) and rid in first:
                    data["countedAt"] = first[rid]
                if _goes_by_lines(r) and row is None:
                    data["madeAt"] = upd
            if part:
                # From here on the record is the stored one with the insurance part
                # taken from the body, so every rule below judges that and the rest
                # of the body is gone.
                mine, why = insurance_rules.part_write(store, rid, data, existing, actor, now_ms(),
                                                       row is None or upd > (row[0] or 0))
                if why:
                    rejected += 1
                    refused.append(_stale_refusal(store, rid, row, actor) if why == insurance_rules.STALE
                                   else {"store": store, "id": rid, "reason": why})
                    continue
                data = dict(mine, **{k: data[k] for k in ("_by", "_byRole", "_org", "updatedAt")})
            elif isinstance(data, dict):
                data.pop(insurance_rules.SEEN, None)      # for a part write to read, and never stored
            # A write that says which copy its change started from, `base`, that copy's stamp here, and which
            # of its fields it changed since, `touched` (server-bugs report, D2; review of 18 Dec, R2-2;
            # contract 4.7). Every field it did not name keeps the stored value, put back before the guards
            # (_keep_untouched), and it is never refused as stale: refusing it, and leaving the phone to
            # re-apply what it named, lost its change to any other field, and one that named none was refused
            # on every Retry. When the stored row is newer than `base` it is an edit made on an old copy. A
            # record without both, as v1 and older phones send, a delete, a write onto a deleted record and a
            # pair on a store no client sends one for go on exactly as before.
            base, touched = r.get("base"), r.get("touched")
            # A part write has none: what it changed is told by what it was shown (insurance_rules.SEEN).
            paired = (actor is not None and not part and store in _PAIRED_STORES and isinstance(existing, dict)
                      and not existing.get("_deleted") and not data.get("_deleted")
                      and isinstance(base, int) and not isinstance(base, bool) and base >= 0
                      and isinstance(touched, list) and all(isinstance(f, str) for f in touched))
            # A part's reorder level, saved by itself, is such a change too, though the phone sends no pair for a part
            # (_level_sent): the level is taken and everything else, the count first of all, stays as it is here.
            level, own, unheard, unsaid = None, upd, False, None
            if store == "parts" and actor is not None:
                level = _level_sent(data, existing, r.get("updatedAt"), upd)
                whole = _whole_at(m["before"] if m else existing, row[0] if row is not None else 0)
                data.pop("wholeAt", None)           # the server's word, whatever a phone's copy has there
                if level == "alone":
                    paired, base, touched = True, 0, list(_LEVEL)
                    data["wholeAt"] = whole
                # Older than the record and no older than its count: that count is as good as if no level had been set.
                # Not a delete, which is told that the part was changed since.
                unheard = (level not in ("alone", "late") and isinstance(existing, dict) and not existing.get("_deleted")
                           and not data.get("_deleted") and whole < upd <= (row[0] or 0))
            # And which sending it came in (4.7, "Sent again"): what of it the server has had already is no change any
            # more, whoever wrote there since. A record that stands just as this phone last sent it is a copy it has
            # seen, though the answer never told it so.
            said = _sending(r) if actor and not part and store in _PAIRED_STORES and _HEARD_COL == "heard" else None
            heard = _heard(row[3]) if row is not None else []
            # And where it says none and has no pair, only its stamp: one from before the stamp this person last found the
            # record as it stands under (kept below) is a request given up on the way, landing behind the next.
            late = bool(actor and not said and not paired and _took(heard, actor["id"], ["", upd]))
            if (actor and store == "policies" and isinstance(data, dict) and not data.get("_deleted")
                    and (_retired_unseen(existing, base, upd, row, said, heard, actor)
                         # who may write the whole bus has the last word on its papers
                         or (not may_write(actor["role"], "buses") and (row is None or not existing or existing.get("_deleted"))
                             and insurance_rules.left_behind(data, _store_row(c, "buses", data.get("busId")))))):
                rejected += 1
                refused.append(_stale_refusal(store, rid, row, actor))
                continue
            if paired and said:
                touched = _still_new(touched, said, heard, actor["id"], base)
            # A press on an Inbox row says all of it at once. "Put away" on a copy that said so before, its seven days over,
            # names no `state`, and a colleague's "Bring back" that this phone had not heard of stood against it.
            if paired and store == "meta" and rid.startswith(_AWAY) and "tap" in touched:
                touched = list(data)
            old_copy = (paired and base < (row[0] or 0)
                        and not (said and _as_it_sent(heard, actor["id"], said, row[0])))
            # Whether the phone gets the stored row from its next pull as it is, that row being newer than the copy it
            # sends: only then may a write that changes nothing be answered without a new stamp. (A phone so far ahead
            # that its stamp was clamped takes no row until its clock is passed, a new stamp or not.)
            behind = isinstance(existing, dict) and (clamped or upd < (row[0] or 0))
            # The other side of the same fact (server-bugs report, W2): a base at the stored stamp means
            # the sender saw the reading it is changing. The odometer and labour hours merge as "the larger
            # wins", right for a phone that never saw a higher reading and wrong for somebody who looked at
            # it and put it right: a typed 1,250,000 km stayed for good, owner included, and the push said
            # applied. The owner or a supervisor on the latest copy may put such a reading down, a bus's own
            # the owner alone (22 Dec). Nobody else, and nobody on an old copy: there the higher reading may
            # be one they never saw.
            lowering = (paired and not old_copy
                        and actor["role"] in (ODOMETER_ROLES if store == "buses" else MANAGER_ROLES))
            # On an old copy the owner's sheet says which number it puts right (_odo_fix_refusal). One that is here
            # already is no change any more, whatever the bus has read since; and what a phone that names no fields
            # has of it is only what it last pulled.
            if store == "buses" and actor is not None and isinstance(existing, dict) and not existing.get("_deleted"):
                if paired:
                    if "odoFix" in touched and existing.get("odoFix") and data.get("odoFix") == existing["odoFix"]:
                        touched = [f for f in touched if f != "odoFix"]
                elif "odoFix" in existing:
                    data["odoFix"] = existing["odoFix"]
                else:
                    data.pop("odoFix", None)
            f = {"buses": "odoWrong", "audits": "untaken"}.get(store)
            if f and actor is not None and isinstance(data, dict):
                data.pop(f, None)                   # the server's word
                if isinstance(existing, dict) and existing.get(f):
                    data[f] = existing[f]
            # The close a card was signed off on, arriving again: the answer to it never reached the phone, and the card
            # was signed off before the phone tried again. As "the later arrival" it put the card back to closed, the
            # sign-off undone, its hours and parts open to change again, and nobody told (test_seam_data_line.js, 10h;
            # fc2a0e4 does it too). It is that close and no other when the time it was made at is the stored one, and
            # it is in the record already. Only on an old copy: a sign-off is taken back by somebody who has seen it.
            if (old_copy and store == "jobcards" and existing.get("status") == "verified"
                    and data.get("status") == "done" and data.get("closedAt")
                    and data["closedAt"] == existing.get("closedAt")):
                touched = [f for f in touched if f != "status"]
            # Text Postgres can read as jsonb (server-bugs report, C1). Next cuts long free text with
            # String.slice, which counts UTF-16 units and can leave half an emoji, sent as "\ud83d";
            # a NUL can be pasted in. Either was stored as sent, SQLite did not mind, and on Postgres
            # every pull that filters on a field of the record cast it to jsonb and failed: one job
            # card stopped every mechanic's sync until someone rewrote it. Now the half emoji becomes
            # U+FFFD and the NUL goes, keys included, and a cleaned record that wins is stamped later,
            # so the device that sent it pulls the clean copy back, as it does a guard's correction.
            # Only one that wins: cleaning merges nothing from the stored row, so it must not make an
            # older write beat a newer one. That one is refused as stale like any other.
            as_sent = True                      # whether what is stored below is what the phone sent, field for field
            if _scrub(data) and (row is None or upd > (row[0] or 0)):
                as_sent = False
                upd = max(upd + 1, now_ms())
                if isinstance(data, dict):
                    data["updatedAt"] = upd
            if actor and isinstance(data, dict):
                # Who first wrote the record survives every later edit; _by is
                # only the last writer.
                if existing and existing.get("_createdBy"):
                    data["_createdBy"] = existing["_createdBy"]
                    data["_createdRole"] = existing.get("_createdRole")
                elif not existing:
                    data["_createdBy"] = actor["id"]
                    data["_createdRole"] = actor["role"]
                else:
                    data.pop("_createdBy", None)
                    data.pop("_createdRole", None)
            # A crew manager's copy of a crew record from before it was linked to a login sends the link back
            # empty (Next makes every crew record with userId null), and a crew manager has no way to take a
            # link off, so the stored link stands (server-bugs report, S1). It is put back here, before the
            # replay check and the guards, as _createdBy is, so that keeping it never makes a write a
            # correction. The guard used to put it back, which changed the payload, and the corrected-payload
            # path below then stamped such a copy, edited offline before the supervisor moved the driver,
            # over the newer record: the old bus and seat came back, and a driver marked left since came back
            # on with their login (review of 18 Dec, F2). bc79b27 refused it as stale. One that wins on its
            # own stamp is still stamped above the stored row further down, so the crew manager's phone
            # pulls the link back.
            relinked = (store == "drivers" and actor is not None and actor["role"] not in MANAGER_ROLES
                        and isinstance(data, dict) and isinstance(existing, dict) and "userId" in data
                        and not data["userId"] and bool(existing.get("userId")))
            if relinked:
                data["userId"] = existing["userId"]
            # The same of a part whose reorder level was set by somebody else since this phone read it: that level stands,
            # put back before the guards so that keeping it never makes an older count win.
            relevelled = level == "older"
            if relevelled:
                for f in _LEVEL:
                    if f in existing:
                        data[f] = existing[f]
                    else:
                        data.pop(f, None)
                if m and upd > m["stamp"]:
                    m["off"], owed[rid] = True, m       # its phone has the other level under a later stamp
            # A login keeps the role it was made with, and its roster record says that role (S2). A copy that
            # says another is put right here, for the reason the link above is: _guard_users used to do it,
            # which changed the payload, and a copy edited before the owner renamed the login then came in
            # over the rename (found beside F2 of the review of 18 Dec). bc79b27 refused it as stale.
            recast = False
            if store == "users" and actor is not None and isinstance(data, dict) and not data.get("_deleted"):
                login = c.execute("SELECT role FROM users WHERE id=?", (rid,)).fetchone()
                if login and data.get("role") != login[0]:
                    data["role"] = login[0]
                    recast = True
            # A bill of a supplier that was folded is the first one's, and its phone hears so.
            shop = data.get("vendorId") if store == "purchases" and actor is not None and isinstance(data, dict) else None
            repointed = isinstance(shop, str) and bool(shop) and _shop_of(c, shop) != shop
            if repointed:
                data["vendorId"] = _shop_of(c, shop)
            # A supplier two phones typed is one (_same_supplier). Folded again when it comes again: nothing to fill in,
            # and stored only for a phone whose stamp is above the fold, which would never take it otherwise.
            if store == "vendors" and actor is not None:
                data.pop("sameAs", None)            # the server's word
                if data.get("_deleted") and isinstance(existing, dict) and existing.get("_deleted") and existing.get("sameAs"):
                    data["sameAs"] = existing["sameAs"]         # taken away by a phone that has not heard: its bills still come
                twin = _same_supplier(c, rid, data, existing) if row is None or isinstance(existing, dict) else None
                if twin:
                    if not (said and _took(heard, actor["id"], said["id"])):
                        rev = _fill_supplier(c, twin, data, actor, rev, lines)
                    rev = _bills_follow(c, rid, twin[0], rev)
                    if row is None or upd > (row[0] or 0):
                        upd = max(upd + 1, now_ms())
                        fold = dict({k: data[k] for k in _META if k in data}, id=rid, name=data["name"], _deleted=True,
                                    sameAs=twin[0], updatedAt=upd)
                        rev = _upsert_record(c, store, rid, fold, upd, rev,
                                             _hear(heard, actor["id"], said, upd, False) if said else None)
                    elif said and not _took(heard, actor["id"], said["id"]):
                        _note_heard(c, store, rid, _hear(heard, actor["id"], said, row[0], False))
                    applied += 1
                    continue
            # The stops taken off a route, before the replay check and the guards for the same reason: dropping one from an
            # older copy is no correction that would bring the rest of that copy in.
            restopped = (store == "routes" and actor is not None and isinstance(data, dict) and isinstance(existing, dict)
                         and _route_stops(data, existing, upd, row[0] or 0, clamped, actor))
            # A driver took a report back, and a supervisor's phone that had not heard so has made a job card from it.
            answered = (store == "driverreports" and actor is not None and actor["role"] in MANAGER_ROLES
                        and _answered_all_the_same(data, existing, upd, row[0] or 0 if row is not None else 0))
            # A gate check's four stamps are the server's: put back before anything below compares the two, so a
            # phone that lacks them, or made its own up, neither is refused for it nor changes them.
            if store == "gatechecks" and actor and isinstance(data, dict):
                hazri_close.restore_gate_stamps(data, existing if isinstance(existing, dict) else None)
            # Idempotent replay, checked before every rule below.
            #
            # A phone that pushed successfully and lost the RESPONSE retries the
            # same record. Into an append-only store — `ledger`, `dutylog`,
            # `crewnotes`, and `fuel`/`def`/`audits`/`attendance` for a
            # non-manager — that retry is refused today even though the first
            # write landed, and the device then quarantines a change the server
            # already has (`04 §3.2`). Nothing was lost, but the person is told
            # something failed and has to look at it.
            #
            # Byte-identical after the server's own stamps are removed is the only
            # safe test: those differ on every write and are not content.
            # `_same_except` already exists for exactly this shape. What the
            # server writes into a record beyond them is set aside further down,
            # case by case (_sent_again).
            if (actor and isinstance(data, dict) and isinstance(existing, dict) and not restopped
                    and _same_except(existing, data, _REPLAY_STAMPED.get(store, ()))):
                # Noted all the same: a request of this phone's from before it may still be on its way.
                if said and not _took(heard, actor["id"], said["id"]):
                    _note_heard(c, store, rid, _hear(heard, actor["id"], said, row[0], True))
                # What it changed it changed back before it went. Nothing is stored, so the phone has to hear the
                # stamp the record keeps: with its own, the later one, it took no change somebody else had made
                # before it and sent after it, and its copy stayed apart from everybody's. Where only the stamp says
                # which of a person's requests is the later one, this one's is kept beside the record: with nothing of
                # it kept, the change they had taken back came in over it when its request landed behind.
                latest = clamped or upd > (row[0] or 0)
                if latest and rid not in owed:
                    same.append({"store": store, "id": rid, "updatedAt": row[0]})
                if (latest or unheard) and not said and not paired and _HEARD_COL == "heard" and not (m and m["moved"]):
                    _note_heard(c, store, rid, _hear(heard, actor["id"], {"id": ["", upd], "over": []}, row[0], False))
                applied += 1
                continue
            # Nothing left of it: the server has had all it says, or its person put back what they had changed. No
            # guard has a change to judge, and one asked all the same told a mechanic taken off the card since that the
            # note the server has was not accepted. The record stays as it is and whose it is. A phone whose own stamp
            # is the later one would never take it from a pull, so for that one it goes out again, stamped above it.
            if paired and said and not touched:
                news = not _took(heard, actor["id"], said["id"])
                if news:
                    heard = _hear(heard, actor["id"], said, row[0], False)
                if not behind:
                    upd = max(upd, now_ms(), row[0] or 0) + 1
                    rev = _upsert_record(c, store, rid, dict(existing, updatedAt=upd), upd, rev, heard)
                elif news:
                    _note_heard(c, store, rid, heard)
                applied += 1
                continue
            fill = actor is not None and store in FILL_EDITORS and isinstance(existing, dict)
            # A fill's removal, or its being put back, that the record has had, sent again because no answer came: what
            # stands here now came after it. Judged anew, a removal took away what somebody had put back since, a putting
            # back brought what somebody had removed, and nobody was told.
            if (fill and said and (data.get("_deleted") or existing.get("_deleted"))
                    and _took(heard, actor["id"], said["id"])):
                if not behind:
                    upd = max(upd, now_ms(), row[0] or 0) + 1
                    rev = _upsert_record(c, store, rid, dict(existing, updatedAt=upd), upd, rev)
                applied += 1
                continue
            # A REMOVED FILL STAYS REMOVED until somebody puts it back (the diesel calendar, 22 Dec). Putting it back is
            # `_deleted: false`, and named: a fill put back once carries that value ever after, in the whole copy an older
            # app sends as well, and those have no way to put one back. Sent as it was once more, its answer lost, or
            # removed on this phone too, it has landed and stands as it is. A correction of it is refused, so that whoever
            # made it is told: as a write to any other deleted record it brought the fill back, and one that had pulled
            # the removal first changed it unseen.
            if fill and existing.get("_deleted") and may_write(actor["role"], store):
                named = touched if isinstance(touched, list) else None
                back = data.get("_deleted") is False and named is not None and "_deleted" in named
                if not back and (named is not None and (not named or "_deleted" in named)
                                 or _same_except(existing, data, ("_deleted",))):
                    if said:                    # known again should somebody put the fill back before its phone tries again
                        _note_heard(c, store, rid, _hear(heard, actor["id"], said, row[0], False))
                    if not behind:              # the phone's stamp is the later one: it takes the removal only from this
                        upd = max(upd, now_ms(), row[0] or 0) + 1
                        rev = _upsert_record(c, store, rid, dict(existing, updatedAt=upd), upd, rev)
                    applied += 1
                    continue
                if not back:
                    rejected += 1
                    refused.append({"store": store, "id": rid, "reason": FILL_GONE})
                    continue
            if actor:
                seen = data.get("sentAt")       # the sending of a gate check this phone has seen, before any put-back
                marked = (store == "gatechecks" and _gate_marks_back(
                    data, existing if isinstance(existing, dict) else {}, paired, actor))
                before_guard = _as_compared(store, data)
                cleared = ()
                reason = None
                came = dict(data) if store == "jobcards" else None          # as its phone has it, what it did not name too
                fixing, serviced = store == "buses" and paired and "odoFix" in touched, False
                if paired:
                    stored = json.loads(row[1])
                    cleared = _keep_untouched(store, data, stored, touched, actor)
                    papers = _papers_said(r) if store in ("buses", "drivers") and "docs" in touched and "docs" in data else None
                    if papers is not None:
                        _keep_papers(data, stored, papers)
                    if store == "gatechecks":
                        reason = _decided_unseen(stored, data, seen, actor)
                    serviced = store == "buses" and _service_after(stored, data, touched)
                    if fixing:
                        reason = _odo_fix_refusal(stored, data, actor)
                    if fixing or serviced:
                        data["odoWrong"] = _wrong_ones(stored, data)
                    # A departure stands against a copy from before it, its status named or not (review of 18
                    # Dec, R2-1; _undoes_departure): it goes back with what was written beside it, and the
                    # phone's own changes land. Only bringing somebody back, a new rejoinedAt, undoes it.
                    if store == "drivers" and old_copy and _undoes_departure(existing, data):
                        for f in _DEPARTURE:
                            if f in stored:
                                data[f] = stored[f]
                            else:
                                data.pop(f, None)
                reworked = False
                if store == "jobcards":
                    reworked, reason = _sent_back(data, existing if isinstance(existing, dict) else {}, actor,
                                                  touched if paired else None, came)
                    if not paired:
                        before_guard = _as_compared(store, data)
                # Removing a fill, and putting it back, change nothing else of it: from a copy of before somebody's
                # correction, either took the correction back, and the log had the remover down for it. Named, it is the
                # person's word as any other field is, whatever their phone's clock says.
                flipped = fill and bool(data.get("_deleted")) != bool(existing.get("_deleted"))
                if flipped:
                    flipped = isinstance(touched, list)
                    cleared = _keep_untouched(store, data, json.loads(row[1]), touched if flipped else ["_deleted"], actor)
                if behind and _sent_again(store, data, existing, seen, actor):
                    if said:
                        _note_heard(c, store, rid, _hear(heard, actor["id"], said, row[0], False))
                    applied += 1
                    continue
                sent = ({f: data.get(f) for f in _MERGE_MAX.get(store, ()) + _MERGE_NONNULL_MAX.get(store, ())}
                        if lowering or fixing else {"lastServiceOdo": data["lastServiceOdo"]} if serviced else
                        _wrong_again(existing, data) if store == "buses" and not paired else {})
                reason = reason or _guard_write(store, rid, data, actor, existing, c)
                if reason:
                    rejected += 1
                    refused.append({"store": store, "id": rid, "reason": reason})
                    print("push refused: %s/%s by %s — %s" % (store, rid, actor["id"], reason))
                    if m and not m["moved"]:
                        owed.pop(rid, None)
                    continue
                # AN OLDER APP'S COPY OF A FILL, which does not say what of it was changed, is judged whole, as before the
                # calendar: one older than the record is stale, though the guard has put back who logged it and when; a
                # list of it that was joined still brings it in. And one of another day or another bus has not heard that
                # the fill was moved. The older apps change neither, so what it wants there is the old day, the old bus
                # and that day's reading: its person is told that somebody was first, however late the copy is stamped. A
                # removal wants nothing there.
                if fill and not existing.get("_deleted") and not isinstance(touched, list):
                    came = json.loads(before_guard)
                    joined = any(data.get(f) != came.get(f) for f in _MERGE_UNION_BY.get(store) or {})
                    if (upd <= (row[0] or 0) and not joined or not data.get("_deleted")
                            and any(data.get(f) != existing.get(f) for f in ("at", "busId"))):
                        rejected += 1
                        refused.append(_stale_refusal(store, rid, row))
                        continue
                for f in cleared:
                    if data.get(f) is None:
                        data.pop(f, None)       # named and not sent: no guard or rule brought it back
                # An old copy's change that comes to what is stored already has landed before: the same push, its
                # answer lost. Stored again it would only go out again to every phone. Without the pair nothing says
                # the phone has not seen the row, and a change of its that the server undid has to go back to it.
                if old_copy and behind and _same_except(json.loads(row[1]), data, ()):
                    if said:
                        _note_heard(c, store, rid, _hear(heard, actor["id"], said, row[0], False))
                    applied += 1
                    continue
                # _guard_write does not only accept or refuse: it CORRECTS. It
                # merges back a parts line a stale device dropped, marks an
                # attendance time unverified, carries a job's crew over. The
                # device that pushed decides whether a pulled record is newer by
                # data.updatedAt, which was stamped above and therefore equals
                # what it already holds — so the correction was pulled by every
                # OTHER phone and never by the one that needed it, which went on
                # showing the job card without the part. A changed payload gets
                # a later timestamp so its author sees it too. What only the
                # server reads (_SERVER_ONLY) is no correction its author needs,
                # and counting it let an older write in over a newer one.
                #
                # An edit made on an old copy is always one: what it holds is the
                # stored row with this phone's change on it, whatever the phone's
                # clock said, and the phone has to pull it back.
                #
                # A write without base and touched that would undo a departure, stamped older than it (review of
                # 18 Dec, R2-1; _undoes_departure), is refused "stale", as one that changed only the status was
                # on bc79b27: nothing says what it changed, so what the merge carried in must not make it a
                # correction. With the pair, the departure was put back before the guards.
                #
                # Nor is a copy of a driver's report from before its answer, or before it was taken back: with what it
                # had yet to hear carried in it would have been open again.
                stale_undo = ((store == "drivers" and not paired and _undoes_departure(existing, data)
                               or store == "driverreports") and row is not None and upd <= (row[0] or 0))
                # A day's use counter is joined key by key, by the higher number (_merge_usage), so it has no order: of a
                # person's two devices the one whose sending comes second is not stale. Refused, it told them that the
                # server had not taken a change nobody had made.
                second_use = store == "usage" and row is not None and upd <= (row[0] or 0)
                for f, v in sent.items():
                    if isinstance(v, (int, float)):
                        data[f] = v              # the reading sent stands, below the stored one or not
                # A part write is always such a correction: what is stored is never the copy that was sent. And whether
                # it is stale is part_write's to say, above: the row's own stamp moves for an odometer too.
                if (part or old_copy or unheard or restopped or answered or second_use
                        or _as_compared(store, data) != before_guard and not stale_undo
                        or (relinked or recast or marked or relevelled or repointed or reworked or m and m["off"])
                        and (row is None or upd > (row[0] or 0))):
                    # The stored row's stamp is in here too, and it has to be.
                    #
                    # This line used to read `max(upd + 1, now_ms())`, which lifts
                    # a corrected payload above the INCOMING stamp and above the
                    # server's own clock — but not necessarily above the row it is
                    # being merged into. The stored stamp comes from a phone, and
                    # a phone set forward writes up to MAX_FUTURE_SKEW_MS ahead of
                    # now; so in exactly the case §4.0 is about, the correction
                    # was computed, re-stamped, and then dropped by step 6 anyway.
                    # Contract §4.2 claims a corrected payload "cannot be dropped"
                    # by the comparison. It could. Now it cannot.
                    #
                    # Bounded, not open-ended: the stored stamp was itself clamped
                    # to now + 5 min on the way in, so this can never run away.
                    upd = max(upd + 1, now_ms(), (row[0] or 0) + 1 if row is not None else 0)
                    data["updatedAt"] = upd
                    as_sent = False
                elif (paired or flipped) and upd <= (row[0] or 0):
                    # Made on the latest copy, so no older edit, but stamped by a phone whose clock is behind the
                    # one that wrote the row: it lands just above the row, where bc79b27 refused it "stale".
                    upd = (row[0] or 0) + 1
                    data["updatedAt"] = upd
            if late and not (restopped and _same_except(existing, data, ())):       # that is the stored route, once more
                upd = min(upd, row[0] or 0)     # the older one, whatever the record's stamp and a guard's correction say
            if row is None or upd > (row[0] or 0):
                # A part's quantity is money. Record every change of it in a store
                # no client can write or delete, with who did it and whether a
                # ledger row justified it — so "correcting" the book to match an
                # emptier shelf stops being invisible.
                if store == "parts" and actor and isinstance(data, dict) and existing is not None:
                    # A missing qty counts as zero. Skipping it let a count go
                    # 10 -> nothing -> 3 with no move logged at all. (A part the
                    # server has never seen is not a move: the bundle's parts are
                    # only pushed the first time someone edits one.)
                    was, now_q = _qty(existing.get("qty")), _qty(data.get("qty"))
                    if was != now_q:
                        moves.append((rid, was, now_q))
                    if level != "alone":                # stored above the last whole write's stamp: _whole_at
                        if _same_except(existing, data, _LEVEL + _SERVER_ONLY["parts"]):
                            unsaid, own = {"id": ["", own], "over": []}, whole      # and noted, as a replay's stamp is
                        if own < upd:
                            data["wholeAt"] = own
                if m:
                    owed.pop(rid, None)                 # stored here, its count with it
                    if m["moved"]:
                        _count_moved(rid, m, counted)
                        data.pop("wholeAt", None)
                if store == "ledger" and actor and isinstance(data, dict) and not data.get("_deleted"):
                    applied_ledger.append(data)
                    if _goes_by_lines(r):
                        fresh.append((data, upd))
                if store == "audits" and actor and row is None and not data.get("_deleted"):
                    audits[rid] = data
                if store == "drivers" and isinstance(data, dict):
                    _sync_disabled_login(c, data)
                if (store == "gatechecks" and isinstance(data, dict) and data.get("status") in ("awaiting", "held")
                        and (existing or {}).get("status") != data["status"]):
                    gate_alerts.append(data)
                if (store == "driverreports" and isinstance(data, dict) and data.get("unsafe") is True
                        and data.get("status") == "open" and not data.get("_deleted")
                        and not (existing or {}).get("unsafe")):
                    unsafe.append(data)
                _log_change(lines, store, rid, m["before"] if m else existing, data, actor)
                if store == "hazri" and actor and row is None:
                    _hazri_change_line(c, lines, rid, data, actor)
                heard = (_hear(heard, actor["id"], said, upd, as_sent) if said
                         else _hear(heard, actor["id"], unsaid, upd, False) if unsaid and _HEARD_COL == "heard" else None)
                rev = _upsert_record(c, store, rid, data, upd, rev, heard)
                applied += 1
                if (store == "incidents" and isinstance(data, dict) and data.get("_deleted")
                        and not (existing or {}).get("_deleted")):
                    rev = _drop_unsent_claim(c, rid, rev)
            elif m and rid in own_lines and not data.get("_deleted"):
                # The older copy of a part that came with lines of its own. They are counted, now or the first time they
                # came; what else it says is older than the record. Told "stale", its person issued it all again. A
                # minimum has its own time, and one that nobody has set another after stands (_level_sent).
                applied += 1
                if _whole(data.get("levelAt")) and data["levelAt"] > (existing["levelAt"] if _whole(existing.get("levelAt")) else 0):
                    m["now"] = dict(m["now"], **{f: data[f] for f in _LEVEL if f in data})
                    owed[rid] = m
            else:
                # The hole `LIVE-ISSUES.md` issue 1 lives in. Until now a record
                # that lost this comparison was not applied, not counted in
                # `rejected` and not named in `refused` — it fell off the end of
                # the loop and the response said 200. The client then cleared the
                # whole batch from its outbox under the comment "everything else
                # landed", so the change stayed in that phone's database, "Waiting
                # to send" dropped to zero, and the server never had it. The code
                # three lines up already knew this failure mode and said so about
                # REFUSED writes: "a refused write is the quietest way to lose
                # work... the server says WHY — pass it on." The identical hole
                # was still open for staleness.
                #
                # The comparison itself is deliberately untouched: changing
                # `upd > row[0]` changes conflict resolution for every v1 device
                # in the field. The fix is step 5 merging first (§4.4) — by the
                # time a record reaches here, no domain rule decided it, so it is
                # the residual **R** case and a person has to see it.
                #
                # `reason` is the literal string "stale", distinct from every
                # other refusal reason in this function, all of which are prose
                # sentences. v2's client switches on it and re-applies; v1, which
                # is not changed, quarantines it — which is strictly better than
                # today, where v1 loses the record silently and says it sent.
                rejected += 1
                refused.append(_stale_refusal(store, rid, row, actor if part else None))
                if m and not m["moved"] and upd < (row[0] or 0):
                    owed.pop(rid, None)     # it takes the newer one as it is; one of the same stamp it would not
        for pid in sorted(owed):
            rev = _put_count(c, pid, owed[pid], actor, rev, lines, counted)
        if audits and not by_lines:
            gone = {r["id"] for r in refused if r["store"] == "parts" and isinstance(r["id"], str)}
            _note_untaken(c, audits, gone)
        if moves or counted:
            rev = _log_stock_moves(c, moves, applied_ledger, actor, rev, counted)
        _write_log(c, lines)
        c.commit()
        c.close()
    # After the lock is released: a push notification is a network call. All of them at once: this save is answered when
    # they are done, and a phone gives up on it after 15 seconds.
    _side_by_side([(_gate_alert, g) for g in gate_alerts] + [(_alert, "unsafe", r, r.get("_by")) for r in unsafe])
    return dict({"ok": True, "applied": applied, "rejected": rejected,
                 "refused": refused, "maxRev": rev}, **({"same": same} if same else {}))


# Contact and document fields that used to ship in the public seed bundle and now
# reach devices only through a signed-in sync.
BACKFILL_FIELDS = {"drivers": ("phone", "altPhone"), "buses": ("crewPhone", "docsFolderId")}


def backfill_contacts(records, actor):
    """Give the server the crew phones and Drive folder links that used to live
    only in the public seed bundle.

    Bundle rows were loaded on each device without ever being pushed, so the
    server may hold no copy of a bus or driver, or a copy without these fields.
    A manager's device sends what it has. Nothing is overwritten: a record the
    server lacks is added with a low timestamp, so any real edit elsewhere still
    wins, and a record it has only gains fields that are empty on the server."""
    added = merged = 0
    with _lock:
        c = db()
        rev = _base_rev(c)
        if _hazri_close(c):          # this writes crew records: the night that ended is stored first
            rev = _base_rev(c)
        for r in records or []:
            if not isinstance(r, dict):
                continue
            store, rid, data = r.get("store"), r.get("id"), r.get("data")
            fields = BACKFILL_FIELDS.get(store) if isinstance(store, str) else None
            if (not fields or not isinstance(rid, str) or _UNSAFE_ID.search(rid)
                    or not isinstance(data, dict) or str(data.get("id")) != rid
                    or data.get("_deleted") or data.get("_redacted")):
                continue
            row = c.execute("SELECT updatedAt,data FROM records WHERE store=? AND id=?",
                            (store, rid)).fetchone()
            if row is None:
                d = dict(data, _by=actor["id"], _byRole=actor["role"], _org="mahalaxmi")
                rev = _upsert_record(c, store, rid, d, int(_number(data.get("updatedAt")) or 1), rev)
                added += 1
                continue
            try:
                cur = json.loads(row[1])
            except Exception:
                continue
            if not isinstance(cur, dict) or cur.get("_deleted"):
                continue
            gain = {k: data[k] for k in fields if data.get(k) and not cur.get(k)}
            if gain:
                cur.update(gain)
                upd = int(row[0] or 0) + 1
                cur["updatedAt"] = max(int(_number(cur.get("updatedAt")) or 0), upd)
                rev = _upsert_record(c, store, rid, cur, upd, rev)
                merged += 1
        c.commit()
        c.close()
    return {"ok": True, "added": added, "merged": merged}


def register_roster(crew=None, pins_out=None, deleted_out=None, actor=None):
    """Materialize server login accounts for every crew (driver/conductor) who has
    none yet, so they can server-authenticate and their writes carry a real,
    attributable identity.

    Each new account gets its OWN random PIN. They used to share one, and the ids
    are public at /roster, so anyone could sign in as any crew member who had not
    changed it. Accounts still on that old shared PIN are given a fresh one here
    too. Every PIN set is written into `pins_out` ({id: pin}) — the only time it
    exists in the clear — so the manager who pressed the button can hand them out.

    The roster is normally SENT by the owner device (`crew` = list of {id,name,role}),
    because the bundled seed loads crew with notify=false and never pushes them — so
    the server has no crew records to scan. When `crew` is omitted we fall back to
    any store='users' records that WERE pushed. Only driver/conductor roles are ever
    created (management accounts keep their real PINs). Idempotent: an existing
    account is never touched; tombstones are skipped, and `deleted_out` is given
    their ids, so the person who asked can be told that nothing went wrong and
    that a deleted login is the owner's to bring back."""
    with _lock:
        c = db()
        # Never resurrect an account that was deliberately deleted.
        #
        # /auth/users/delete tombstones the synced roster row, but a device that
        # has not pulled that tombstone yet still lists the person — and the crew
        # list is SENT by the device. Pressing "Activate crew server logins" on a
        # stale phone therefore re-created every account the owner had just
        # removed: 57 conductor logins deleted, all 57 back minutes later, from
        # one device that had not caught up. The tombstone here is the authority,
        # not whatever a client sent.
        dead = set()
        for rid, data in c.execute("SELECT id,data FROM records WHERE store='users'").fetchall():
            try:
                if json.loads(data).get("_deleted"):
                    dead.add(rid)
            except Exception:
                continue
        if crew:
            items = [(x.get("id"), x.get("name") if _text_ok(x.get("name")) else None, x.get("role")) for x in crew
                     if isinstance(x, dict) and x.get("role") in ("driver", "conductor") and _text_ok(x.get("id"))]
        else:
            items = []
            for rid, data in c.execute("SELECT id,data FROM records WHERE store='users'").fetchall():
                try:
                    d = json.loads(data)
                except Exception:
                    continue
                if d.get("_deleted") or d.get("role") not in ("driver", "conductor"):
                    continue
                items.append((rid, d.get("name"), d.get("role")))
        created = 0
        skipped = 0
        for rid, name, role in items:
            if not rid:
                continue
            if rid in dead:
                skipped += 1
                if deleted_out is not None:
                    deleted_out.append(rid)
                continue
            if c.execute("SELECT 1 FROM users WHERE id=?", (rid,)).fetchone():
                continue
            pin = random_pin()
            salt = uuid.uuid4().hex
            c.execute("INSERT INTO users(id,name,role,salt,pin_hash) VALUES(?,?,?,?,?)",
                      (rid, name or rid, role, salt, hash_pin(salt, pin)))
            _log_login(c, actor, rid, "add", name or rid, {"name": [None, name or rid], "role": [None, role]})
            if pins_out is not None:
                pins_out[rid] = pin
            created += 1
        # Existing crew still on the old shared PIN. Login refuses it, so until
        # this runs they cannot sign in; after it, each has a PIN of their own.
        for rid, name, salt, ph in c.execute(
                "SELECT id,name,salt,pin_hash FROM users WHERE role IN ('driver','conductor')").fetchall():
            if hash_pin(salt, CREW_DEFAULT_PIN) != ph:
                continue
            pin = random_pin()
            nsalt = uuid.uuid4().hex
            c.execute("UPDATE users SET salt=?, pin_hash=? WHERE id=?", (nsalt, hash_pin(nsalt, pin), rid))
            _log_login(c, actor, rid, "edit", name, pin=True)
            if pins_out is not None:
                pins_out[rid] = pin
        c.commit()
        c.close()
    if skipped:
        print("register_roster: ignored %d deleted account(s) a client asked to re-create" % skipped)
    return created


# A pull page is really governed by BYTES, not by a record count. Six hundred rows
# of text and six hundred rows carrying a photo are the same number and two very
# different responses, and the platform's body limit is 4.5 MB. The client's push
# has had a byte budget since it was written; pull only ever had the count -- so the
# count had to be small enough for the worst-case page, and was therefore small for
# every page. A fleet-sized first sync became 135 sequential round trips, measured
# at 96ms of request overhead each before Postgres does any work.
#
# With a byte budget the count can be the backstop it should be: whichever runs out
# first ends the page, and a page always ends on a rev boundary.
_STORE_NAME = re.compile(r"^[a-z][a-z0-9]{1,30}$")
PULL_LIMIT = int(os.environ.get("PULL_LIMIT", "2000"))
PULL_MAX_BYTES = int(os.environ.get("PULL_MAX_BYTES", "2500000"))   # ~2.5 MB, well under 4.5
# Per-record JSON overhead beyond the stored `data` blob: the store name, the id,
# updatedAt, rev and their punctuation. Deliberately generous -- going over the
# budget costs a 413 from the platform, going under costs one extra round trip.
PULL_REC_OVERHEAD = 160
# How large a stored copy may be before a stale refusal stops carrying it. A job
# card whose photo upload failed holds the image inline as a `data:` URL and
# travels in every pull and push (`03 §6`; a driver's phone once failed to store
# crew because of 21 MB of it), so without a cap one such card in a batch of a
# thousand would make the refusal list the biggest thing in the response.
STALE_COPY_MAX_BYTES = int(os.environ.get("STALE_COPY_MAX_BYTES", str(256 * 1024)))


# Who may see crew contact details, identity documents and pay. Everyone else still
# syncs every store — the screens depend on it — but gets those fields removed
# from other people's records before they leave the server.
# NOT a read-authorisation set any more. In v1 a role in here received every
# store and a role outside it received everything the handful of named checks
# below did not withhold, which is `LIVE-ISSUES.md` issue 2. The store-level
# decision now comes from v2_perms, and PII_ROLES is only the field-redaction
# set (contract §1.1, §3.3).
PII_ROLES = ("owner", "supervisor", "crewmanager")
# One copy, in v2_perms, because this list had already drifted once: a crew
# member's emergency contact and their reference's phone number were not in it
# and so reached every login, conductors included (`03 §9.26`).
_DRIVER_PRIVATE = v2_perms.FIELD_REDACT["drivers"]
# A labour rate and a day's revenue decide what work costs and what the business
# took. One row in this store was handing both to every login.
_META_MONEY = v2_perms.FIELD_REDACT["meta"]


# Live-GPS history. Every screen that reads it looks back 7 days at most (the
# safety screen, the insight cards, a bus's recent events) and only owner and
# supervisor can open any of them — but the table had grown past 42,000 rows and
# /pull handed every one to every device. A phone re-downloading the fleet spent
# its evening on telemetry nobody would ever look at, which is most of what
# "it keeps loading" was.
GPS_HISTORY_ROLES = ("owner", "supervisor")
GPS_HISTORY_MS = int(os.environ.get("GPS_HISTORY_DAYS", "30")) * 86400000

# How much history a phone actually needs, per store.
#
# These are append-only trails — telemetry, stop arrivals, seat changes, stock
# moves, counts, usage. They grow for ever (gpsevents reached 42,000 rows and
# triplog adds stops x buses x days, roughly 55,000 a year), every device
# downloaded all of it, and load() re-reads the lot on every sync tick. The
# windows are set from what the screens actually look back over, with room to
# spare: learned stop times use 21 days, unexplained stock moves 90, the usage
# dashboard 30. A record older than its window is simply not sent.
HISTORY_DAYS = {
    "gpsevents":  int(os.environ.get("GPS_HISTORY_DAYS", "30")),
    "triplog":    int(os.environ.get("TRIPLOG_HISTORY_DAYS", "120")),
    "stockmoves": int(os.environ.get("STOCKMOVES_HISTORY_DAYS", "180")),
    "usage":      int(os.environ.get("USAGE_HISTORY_DAYS", "90")),
    "audits":     int(os.environ.get("AUDITS_HISTORY_DAYS", "365")),
    "dutylog":    int(os.environ.get("DUTYLOG_HISTORY_DAYS", "365")),
    # Aligned with dutylog's window on purpose: the two are read against each
    # other for measure 5 ("buses on tonight's board still showing an empty seat
    # at departure"), and a store that answers for a shorter period than the one
    # it is compared with makes the comparison quietly wrong.
    "nightlist":  int(os.environ.get("NIGHTLIST_HISTORY_DAYS", "365")),
}
# The hazri's window is judged on the night in a record's id, not on when it was written, so it is not in HISTORY_DAYS:
# hazri_rules.kept_sql in pull() and hazri_rules.kept in redact_for, one rule.
HAZRI_HISTORY_DAYS = hazri_rules.history_days(os.environ.get("HAZRI_HISTORY_DAYS"))
# And who has a screen for it at all. A driver's phone was downloading the
# complete stock-movement ledger of the garage.
# Kept as the record of WHY each window exists, but it no longer decides who may
# read a store: that is v2_perms' single table, and two copies of a read rule are
# how they drift apart. Every list here is a subset of `v2_perms.read_roles`,
# which `test_readscope.py` asserts — `usage` is the one that differs, because
# every role now receives its own usage row (contract §3.3, §4.4).
HISTORY_ROLES = {
    "gpsevents":  GPS_HISTORY_ROLES,
    "stockmoves": ("owner", "supervisor", "store"),
    "usage":      ("owner", "supervisor"),
    "audits":     ("owner", "supervisor", "store"),
}


# Which roles own rows by something other than their login id, so the crew-bank
# read below is skipped entirely for everybody else.
_CREW_SCOPED_ROLES = frozenset(
    r for st in v2_perms.OWN_ROWS_SUBJECT for r in v2_perms.OWN_ROWS_ONLY[st][1])
_CREW_MEMO = {"key": None, "by_user": {}}


def _scoped_actor(c, actor):
    """`actor` plus the ids its own-rows predicates need: `crewId` and `busId`.

    Three different ids hide behind one login. `attendance.userId` is the login
    id; `trips.driverId` is the CREW-BANK id (`saveStartTrip` writes `d.id`, and
    the write guard reads it the same way); `triplog.busId` and `routes.busId`
    are the bus. A predicate built on the wrong one matches nothing and the
    screen is blank with no error — which is exactly what happened to the v1
    driver's trip-cash card.

    The read is memoised on the crew store's own (count, max rev), the pattern
    `_crew_review_index` already uses: /pull runs every four seconds on every
    device, and scanning 110 crew records on each one to find a single row would
    be a cost paid for ever. The aggregate that checks the memo is served by the
    (store, rev) index. `_guard_write` already does this read unmemoised on
    every driver push, so the pattern is not new here — only the memo is.
    """
    if not actor or actor.get("role") not in _CREW_SCOPED_ROLES or c is None:
        return actor
    try:
        key = tuple(c.execute(
            "SELECT COUNT(*), COALESCE(MAX(rev),0) FROM records WHERE store='drivers'"
        ).fetchone())
    except Exception:
        key = None
    if key is None or _CREW_MEMO["key"] != key:
        _CREW_MEMO["key"], _CREW_MEMO["by_user"] = key, {}
    uid = actor.get("id")
    if uid not in _CREW_MEMO["by_user"]:
        crew = _crew_record_for(c, uid) or {}
        _CREW_MEMO["by_user"][uid] = (crew.get("id"), crew.get("busId"))
    crew_id, bus_id = _CREW_MEMO["by_user"][uid]
    return dict(actor, crewId=crew_id, busId=bus_id)


def _record_at(d):
    """When a record happened. `at` on the trails, `lastAt` on a usage row, and
    `updatedAt` for anything else — every record carries that one."""
    if not isinstance(d, dict):
        return 0
    for f in ("at", "lastAt", "updatedAt"):
        v = d.get(f)
        if isinstance(v, (int, float)) and v > 0:
            return int(v)
    return 0


def _never_for(actor):
    """Stores this actor can never receive a single record from.

    pull() pages through the table by rev. Most of that table is GPS events, and
    only the owner and the supervisor are allowed to see those, so a driver's or a
    mechanic's brand-new phone spent most of its first sync being handed pages that
    redact_for then emptied completely -- the cursor advanced, nothing arrived, and
    the screens that were waiting on real records stayed blank for minutes. This
    lets the query skip those stores instead of reading them to throw them away.

    These are redact_for's own rules, read once in store terms rather than written
    out a second time, and test_pullscope.py checks the two against each other for
    every role and every store. The asymmetry matters: naming one store too few
    here only costs a little speed, while naming one too many means every device
    with that role silently never receives it -- which is the failure this is meant
    to cure, not cause.

    Nothing here is about one record's age. The history stores are still read and
    still trimmed per record by redact_for, because `old` is a property of a row
    and not of a store.

    This used to be a hand-written list of the stores each role was denied, and
    its sibling `redact_for` was another one — which is how a `conductor` token
    came to be able to pull supplier bills, the stock ledger and gate selfies
    (`LIVE-ISSUES.md` issue 2). Both are now DERIVED from the one table in
    `v2_perms`, so there is no second copy left to drift."""
    return v2_perms.never_for(actor)


def redact_for(actor, rec):
    """The copy of a record this actor is allowed to receive, or None to omit it.

    /pull used to hand every authenticated role the whole table, so a conductor's
    login could download every colleague's Aadhaar and licence numbers, document
    photos, phone numbers and salary. The client hid them; the server did not.

    Two layers, in this order and never the other way round:

    1. **May this role receive a record from this store at all?** One table,
       `v2_perms.STORE_READ_ROLES`, and a store absent from it is sent to nobody.
       This is the inversion: v1 named what it withheld and returned the rest to
       every authenticated login, which is why a conductor token — zero
       capabilities, zero routes — could pull supplier bills, purchases, the
       vendor registry, parts, the stock ledger, job-card costs, fuel, driver
       trip cash, challan liabilities, garage settings, all-staff attendance and
       gate checks with their selfies. Hiding a screen in `PERMS` never changed
       any of that (`LIVE-ISSUES.md` issue 2, `ux §4.3`).
    2. **Which fields come out of it?** The age window and the field drops,
       unchanged in spirit. `PII_ROLES` governs only this second layer now.
    """
    st, d = rec["store"], rec["data"]
    role = (actor or {}).get("role")
    # First, before anything else looks at the record. Deny by default: an
    # unknown store is None for every role, which is what makes adding a store
    # (`nightlist`) safe — it reaches nobody until it is named in the table.
    if not v2_perms.may_read(role, st):
        return None
    if st == "hazri":
        return rec if hazri_rules.kept(rec.get("id") or d.get("id") or "", now_ms(), HAZRI_HISTORY_DAYS) else None
    # The per-record ownership rule, as a backstop on the SQL predicate pull()
    # already applied, derived from the same map rather than restated.
    #
    # Every one of the seven own-rows stores is narrowed in SQL now, `triplog`
    # included: an earlier version of this comment said `triplog` was
    # "post-filtered by design", and it was not — the rule returned early on a
    # null field and let every bus's stop times through. A comment claiming a
    # protection that does not exist is worse than no comment, because the next
    # reader stops looking. `triplog` and `routes` are keyed on the actor's bus,
    # which `_scoped_actor` resolves, and this backstop is what stands behind
    # `?store=` (a different path through pull()) and behind any caller that
    # never went through pull() at all.
    if not v2_perms.own_row_ok(st, actor, d):
        return None
    # The same backstop for a store whose "mine" is a list rather than a column.
    # `jobcards` is the only one: a mechanic received every card in the fleet
    # because membership is `assignees[].userId` and no (field, roles) pair can
    # say that. This call is the boundary — the SQL fragment in pull() is a
    # volume filter in front of it and is allowed to be looser, never tighter.
    if not v2_perms.member_row_ok(st, actor, d):
        return None
    # Checked before the PII_ROLES shortcut: this is about volume, and it
    # applies to the owner's phone as much as anyone's. Omitted records still
    # count as sent — pull() takes its cursor before redaction — so the client
    # does not ask for them again.
    if st in HISTORY_DAYS:
        if _record_at(d) < now_ms() - HISTORY_DAYS[st] * 86400000:
            return None
        return rec
    if not isinstance(d, dict):
        return rec
    # An Inbox row put away (_guard_away): its id can name a person, so it goes to the two roles with that Inbox, and to
    # nobody once it is over. None is ever deleted, and a new phone would be sent every one there was. pull() leaves them
    # out of its query too.
    if st == "meta" and (rec.get("id") or d.get("key") or "garage") != "garage":
        at = d.get("at")
        if role not in MANAGER_ROLES or not isinstance(at, (int, float)) or at < now_ms() - AWAY_SENT_MS:
            return None
    # The garage settings row is read by every login for the geofence and the
    # late cutoff, and carried the labour rate and the daily revenue with it. The
    # money fields come out for the roles whose screens never price anything —
    # including the crew manager, which is why this sits ABOVE the PII_ROLES
    # shortcut rather than below it. See v2_perms.META_MONEY_ROLES for who keeps
    # them and which five screens would otherwise read zero.
    if st == "meta" and role not in v2_perms.META_MONEY_ROLES:
        drop = _META_MONEY
    elif not actor or role in PII_ROLES:
        drop = ()
    elif st in ("rbreviews", "rbcomplaints") and role == "office":
        # The office may read the review; it may not read the passenger out of
        # it. `itslookup` is withheld at the store level for carrying a PNR, a
        # seat and a fare — and a review record carries the very same fields, so
        # withholding one and not the other was a rule that only looked strict. A
        # PNR plus a date is a booking-lookup credential on our own portal; the
        # leaderboard needs the stars, the words, the route and whose trip it was.
        drop = v2_perms.FIELD_REDACT[st]
    elif st == "drivers" and d.get("userId") != actor.get("id"):
        # With them a paper's photo link that a client wrote beside `docs`, in a field named by its way there
        # (docs.license.photo; Saathi Next until 22 Dec 2026). The records that have one keep it: a field the
        # stored record holds is carried over every later write.
        drop = _DRIVER_PRIVATE + tuple(k for k in d if k.startswith("docs."))
    elif st == "buses":
        drop = v2_perms.FIELD_REDACT["buses"]
    else:
        drop = ()
    # The insurance policy's document goes to INSURANCE_ROLES alone, a set of its own:
    # the crew manager is in PII_ROLES and not in it, the office the other way round.
    seen = v2_perms.without_policy_photo(role, d) if st == "buses" else d
    if seen is not d or any(k in d for k in drop):
        # Marked, so the device knows this copy is partial: it is never pushed back,
        # and a full copy replaces it if a manager later signs in on that device.
        rec = dict(rec, data=dict({k: v for k, v in seen.items() if k not in drop}, _redacted=True))
    if v2_perms.may_write_insurance_part(role, st):
        # Comes back with the office's policy save, and says what that save changed.
        part = insurance_rules.part_seen(st, d)
        if part is not None:
            rec = dict(rec, data=dict(rec["data"], **{insurance_rules.SEEN: part}))
    return rec


def _pull_page(c, since, maxrev, limit, gap, gap_args):
    """The rows of one /pull page and whether it filled up: `(rows, full)`. `gap` and `gap_args` are
    the filter, applied to both statements alike. Called only from pull()."""
    rows = c.execute(
        "SELECT store,id,data,updatedAt,rev," + _HEARD_COL + " FROM records WHERE rev>? AND rev<=?" + gap +
        " ORDER BY rev ASC LIMIT ?", tuple([since, maxrev] + gap_args + [limit])).fetchall()
    # Trim to the byte budget before anything else looks at the page. The cut
    # lands on a rev boundary for the same reason the count-based one does:
    # two rows can share a rev (see pull()'s docstring), and splitting a group
    # would let the client advance its cursor past records it never received.
    trimmed_for_bytes = False
    if rows:
        total = 0
        over_at = None
        for n, row in enumerate(rows):
            total += len(row[2] or "") + PULL_REC_OVERHEAD
            if total > PULL_MAX_BYTES:
                over_at = n
                break
        if over_at is not None:
            boundary = rows[over_at][4]
            keep = [r for r in rows if r[4] < boundary]
            if not keep:
                # The very first rev group is over budget on its own. Send it
                # whole anyway: trimming to nothing would mean the client asks
                # for this same page for ever and never gets past it. One
                # oversized batch is a big response; no response is a dead device.
                first = rows[0][4]
                keep = [r for r in rows if r[4] == first]
            rows = keep
            trimmed_for_bytes = True
    # Whether the page stopped because it filled up, read before the rev-group
    # fix-up below can push the count past the limit. A byte-trimmed page is
    # already on a rev boundary, so it skips that fix-up but still counts as
    # full -- otherwise the cursor would jump to the table maximum and step over
    # everything this page just left behind.
    full = trimmed_for_bytes or len(rows) == limit
    if rows and full and not trimmed_for_bytes:
        last = rows[-1][4]
        # Drop the trailing partial rev group unless it is the whole page, in
        # which case take the rest of that group so progress is still made.
        trimmed = [r for r in rows if r[4] < last]
        if trimmed:
            rows = trimmed
        else:
            # LIMIT must precede OFFSET for SQLite; a bare OFFSET is Postgres-only.
            rows += c.execute(
                "SELECT store,id,data,updatedAt,rev," + _HEARD_COL + " FROM records WHERE rev=?" + gap +
                " ORDER BY id ASC LIMIT ? OFFSET ?",
                tuple([last] + gap_args + [1000000, len(rows)])).fetchall()
    return rows, full


def pull(since, limit=None, actor=None, only=None, defer=None):
    """One page of records newer than `since`, oldest rev first.

    This used to return the whole table. On a serverless host that meant a first
    sync — 2,900 records read from Postgres in another region and serialised in
    one response — ran past the function timeout and returned 504. The client
    only stores its cursor after a SUCCESSFUL pull, so every retry started from
    zero and hit the same wall: a brand-new device could never finish syncing,
    and every phone being handed out is a brand-new device.

    Paging is by rev, and a page never splits a rev group. Every record written
    takes a rev of its own (_upsert_record), but two rows can still share one:
    two containers did that before revs were taken under a shared lock (see
    _base_rev), and two processes on one SQLite file still can. Cutting mid-group
    would let the client advance its cursor past records it never received.
    """
    limit = limit or PULL_LIMIT
    _hazri_close_now()          # before the page is read, so that it carries a night that has just ended
    # Leave out the stores this actor could never be sent anyway. Both queries below
    # must use the same filter, or completing a rev group would quietly readmit a
    # row the page had just excluded.
    skip = sorted(_never_for(actor))
    if defer:
        # Stores this device is choosing to fetch later, on a cursor of their own.
        # Treated exactly like the stores it may never have: left out of the page,
        # and the cursor still clears past them, which is only safe BECAUSE the
        # second cursor goes back for them. See DEFERRED_STORES in sync.js.
        skip = sorted(set(skip) | set(defer))
    gap = (" AND store NOT IN (%s)" % ",".join(["?"] * len(skip))) if skip else ""
    if only:
        # The mirror image: fetch nothing BUT these, for the deferred drain. A store
        # the actor may never see stays excluded even if it is asked for by name.
        allow = sorted(set(only) - set(_never_for(actor)))
        if not allow:
            # Nothing in these stores can reach this actor, so they hold all of it up to the
            # table's end. This answered `since`, and both clients keep the cursor of such a
            # pass apart from the main one (lastRevDeferred), so for a login that never gets
            # GPS it never moved and drainPlan() ran the GPS pass on every tick: two polls
            # every four seconds from each store, mechanic and driver PC (speed report, #7).
            with _lock:
                c = db()
                top = c.execute("SELECT COALESCE(MAX(rev),0) FROM records").fetchone()[0]
                c.close()
            return {"records": [], "maxRev": top, "more": False,
                    "tableMax": top, "serverTime": now_ms()}
        gap = " AND store IN (%s)" % ",".join(["?"] * len(allow))
        skip = allow
    with _lock:
        c = db()
        # Per-record ownership, in SQL rather than after the page is read.
        #
        # `attendance` alone grows ~100 people x 2 x 365 rows a year, and handing
        # a driver's phone the whole table so redaction can drop 99% of it
        # recreates exactly the bug the skip list above was written to cure: a new
        # device spending its first sync on pages that arrive empty. So the
        # narrowing goes into the query — on BOTH statements, for the same reason
        # the skip list is on both. Completing a rev group with a different
        # filter would readmit a row the page had just excluded, and the device
        # would never know.
        #
        # Built here, inside the lock, because three of the predicates are keyed
        # on the actor's crew record rather than on their login id, and resolving
        # that needs the connection. `scoped` is what every later step uses,
        # redaction included, so the SQL filter and the per-record backstop can
        # never be looking at two different identities.
        #
        # The fragments filter a page rather than a table: they are
        # `json_extract` on an unindexed expression, applied after the
        # `store`/`rev` predicates the composite index serves. That is a claim,
        # and slice B5 measures it on the fleet-sized fixture rather than taking
        # it from here — and it should now also measure the crew read above.
        scoped = _scoped_actor(c, actor)
        own_sql, own_params = [], []
        _dialect = "postgres" if _USE_PG else "sqlite"
        for _st in sorted(v2_perms.OWN_ROWS_ONLY):
            _pred = v2_perms.own_rows_predicate(_st, scoped, _dialect)
            if not _pred:
                continue
            _frag, _args = _pred
            own_sql.append(" AND (store<>? OR %s)" % _frag)
            own_params.append(_st)
            own_params.extend(_args)
        # And the membership stores, same shape, same two statements. Kept as a
        # second loop rather than folded into the first because the predicates
        # come from different maps and a single loop over a merged key set would
        # hide which map a store was narrowed by.
        for _st in sorted(v2_perms.OWN_ROWS_MEMBER):
            _pred = v2_perms.member_rows_predicate(_st, scoped, _dialect)
            if not _pred:
                continue
            _frag, _args = _pred
            own_sql.append(" AND (store<>? OR %s)" % _frag)
            own_params.append(_st)
            own_params.extend(_args)
        # The Inbox rows put away that redact_for would throw away: every phone's pull read each of them. By the row's own
        # columns, so nothing in a record can make this fail. Its stamp is never before its `at`.
        if actor:
            gap += " AND (store<>'meta' OR id='garage'%s)" % (
                " OR updatedAt>=%d" % (now_ms() - AWAY_SENT_MS) if actor.get("role") in MANAGER_ROLES else "")
        # The hazri's older nights are left out by the query, not read and thrown away. It reads the id alone, so
        # the fallback below keeps it.
        window_sql, window_args = "", []
        if ("hazri" in skip) == bool(only):          # `skip` is what is left out, or with `only` what is taken
            frag, window_args = hazri_rules.kept_sql(now_ms(), HAZRI_HISTORY_DAYS)
            window_sql = " AND " + frag
        plain_gap = gap + window_sql  # without what reads a record's fields; see the fallback below
        gap += "".join(own_sql) + window_sql
        # One list of bound values for the gap, in the order the placeholders
        # appear. `skip` stays the store-name list, because the two queries below
        # each splice it between their own parameters and a second meaning for
        # one name is how a placeholder count comes to disagree with its
        # arguments.
        gap_args = list(skip) + own_params + window_args
        # The bound is read BEFORE the page and the page is clamped to it. Read the
        # other way round -- which is how this was -- a record committed between the
        # two statements lands inside maxrev but outside the page, and since a page
        # that did not fill now moves the cursor straight to maxrev, that record is
        # stepped over and never asked for again. The connection is READ COMMITTED
        # and _lock is per-process while this runs as several serverless containers,
        # so the window is real rather than theoretical, and a record lost this way
        # is lost silently on that one device until somebody edits it again.
        maxrev = c.execute("SELECT COALESCE(MAX(rev),0) FROM records").fetchone()[0]
        try:
            rows, full = _pull_page(c, since, maxrev, limit, gap, gap_args)
        except Exception as e:
            if not own_sql:
                raise
            # A row the own-rows SQL cannot read: on Postgres, one that jsonb refuses (half an emoji,
            # a NUL or a NaN stored before push() cleaned them; server-bugs report, C1). That failed
            # this pull, and the next, every four seconds, and a failed pull never moves the cursor,
            # so the device never got past the row. The page is read again with the store filter
            # alone: the SQL is only a volume filter, redact_for below is the boundary and still
            # decides every row, and once the cursor is past the row the SQL is used again. Only the
            # error's kind is logged: Postgres quotes the row in its message.
            print("pull: own-rows filter failed (%s); page read without it, since=%d"
                  % (type(e).__name__, since))
            rows, full = _pull_page(c, since, maxrev, limit, plain_gap, list(skip) + window_args)
        c.close()
    recs = []
    mine = (actor or {}).get("id", "") + "/"
    for (st, i, d, u, rv, h) in rows:
        try:
            rec = {"store": st, "id": i, "data": json.loads(d), "updatedAt": u, "rev": rv}
            # Which sendings of the person who asks this copy has taken (4.7, "Sent again"): {page: number}, left out
            # when none, null when an older one of theirs may have been forgotten.
            if h:
                heard = _heard(h)
                got = {page[len(mine):]: no for page, no, _, _ in heard if page.startswith(mine) and page != mine}
                if got or len(heard) >= _HEARD_KEEP:
                    rec["heard"] = got or None
            recs.append(rec)
        except Exception:
            # Not JSON at all, which no writer here produces. Left out but counted as sent, as a
            # redacted row is: raising here failed every pull that reached it, for good.
            print("pull: %s/%s at rev %s is not JSON; left out" % (st, i, rv))
    # maxRev is the cursor the client stores: the last rev actually SENT, not the
    # table maximum, or it would skip everything this page left behind.
    # A page that did not fill up holds every record this actor can still receive,
    # so the cursor clears the skipped tail in one step. Without this, a device whose
    # remaining records are all stores it may not see would need another round trip
    # to be told there is nothing in them.
    cursor = maxrev if not full else (rows[-1][4] if rows else maxrev)
    # Redact AFTER the cursor is taken: an omitted record must still count as
    # sent, or the client would ask for the same page forever.
    # `scoped`, not `actor`: the per-record backstop has to be asking the same
    # question the SQL asked. With the bare token it would have no crew id, deny
    # every own-rows record the query had just correctly selected, and empty the
    # page — the failure being fixed, one layer down.
    recs = [x for x in (redact_for(scoped, r) for r in recs) if x is not None]
    return {"records": recs, "maxRev": cursor, "more": cursor < maxrev, "tableMax": maxrev,
            "serverTime": now_ms(), "hears": _HEARD_COL == "heard"}


# ----------------------------- GPS simulator -------------------------------
# Stands in for the bus tracker's API. The client adapter (GpsProvider in app.js)
# calls GET /gps?busId=..&odo=.. ; swap this for the real provider in production.
GPS_STATE = {}                 # busId -> {t0, odo0}   (simulator fallback)
LIVE_GPS = {}                  # normalised reg -> latest real telemetry from provider
JAIPUR = (26.9124, 75.7873)

# Dedicated token the GPS provider (AirFi) uses for /gps/ingest. Sourced from the
# GPS_INGEST_TOKEN env var, falling back to the git-ignored .gps_ingest_token file.
# No insecure default: if it's unset (or still a demo placeholder), /gps/ingest is
# refused so nobody can push fake telemetry.
def _read_gps_token():
    t = os.environ.get("GPS_INGEST_TOKEN", "").strip()
    if t:
        return t
    # Fallbacks: a Render Secret File, or the local git-ignored file.
    for p in (os.path.join(os.path.dirname(os.path.abspath(__file__)), ".gps_ingest_token"),
              "/etc/secrets/GPS_INGEST_TOKEN", "/etc/secrets/.gps_ingest_token"):
        try:
            with open(p) as f:
                v = f.read().strip()
                if v:
                    return v
        except Exception:
            pass
    return ""
GPS_INGEST_TOKEN = _read_gps_token()
_GPS_TOKEN_OK = bool(GPS_INGEST_TOKEN) and "demo" not in GPS_INGEST_TOKEN.lower() and "change-me" not in GPS_INGEST_TOKEN.lower()


# Read-only agent keys (operator-agents' passenger agent reads where a bus is).
# AGENT_KEYS="name:sha256hex,name2:sha256hex" holds only digests; the key itself
# lives with the agent. Revoke a key by deleting its entry. Read on every request
# and never cached at import. An environment change on Vercel still reaches a
# deployment only through a new deployment, so a revoked key stops working when
# the deployment that carries the change is live.
def agent_keys():
    keys = {}
    for item in os.environ.get("AGENT_KEYS", "").split(","):
        name, _, digest = item.strip().partition(":")
        digest = digest.strip().lower()
        if name and len(digest) == 64 and all(ch in "0123456789abcdef" for ch in digest):
            keys[name.strip()] = digest
    return keys


def agent_for(header):
    """The agent's name for `Authorization: Agent <key>`, or None. Only /gps/latest,
    /gps/fleet and the /agent/ routes ever ask; no other route knows this principal."""
    if not header or not header.startswith("Agent "):
        return None
    digest = hashlib.sha256(header[6:].strip().encode()).hexdigest()
    for name, expected in agent_keys().items():
        if hmac.compare_digest(digest, expected):
            return name
    return None


# What a key may open. AGENT_SCOPES="name:gps,crew;name2:papers" lists, per agent, the
# scopes it holds: gps (/gps/latest and /gps/fleet), and crew, coaching and papers
# (one /agent/ route each). Agents are separated by ";", an agent's scopes by ",".
# An agent AGENT_SCOPES does not list, or no AGENT_SCOPES at all, holds gps only,
# which is all a key could do before scopes. A listed agent holds exactly the known
# scopes it lists, so leaving gps out withdraws it without touching the key. Read on
# every request and never cached at import, as AGENT_KEYS is.
AGENT_SCOPE_NAMES = frozenset(("gps", "crew", "coaching", "papers"))
# The scope that opens each /agent/ route. A path not listed here is not a route.
AGENT_ROUTE_SCOPE = {"/agent/crew": "crew", "/agent/coaching": "coaching", "/agent/bus-papers": "papers"}


def agent_scopes(name):
    """The set of scopes the agent `name` holds, read from AGENT_SCOPES right now.

    The edges: an agent listed twice holds what its last entry says. An entry's name is
    the text before its first colon, or the whole entry when it has none, so
    `operator-agents=gps` names nobody: the agent reads as unlisted and keeps gps. A
    bare name (`operator-agents`, or `operator-agents:`) is listed with no scopes, so
    it holds none."""
    held = {}
    for item in os.environ.get("AGENT_SCOPES", "").split(";"):
        who, _, scopes = item.partition(":")
        held[who.strip()] = {s.strip() for s in scopes.split(",")} & AGENT_SCOPE_NAMES
    return held.get(name, {"gps"})


def agent_with_scope(header, scope):
    """(name, None) when `header` is a valid agent key and the agent holds `scope`;
    (None, 401) when it is not a valid agent key; (name, 403) when the agent lacks
    the scope. The one place an agent is let in or turned away."""
    name = agent_for(header)
    if not name:
        return None, 401
    if scope not in agent_scopes(name):
        return name, 403
    return name, None


_REG_RX = re.compile(r"^([A-Z]{2})(\d{1,2})([A-Z]{1,3})(\d{1,4})$")


def norm_reg(s):
    """The one key a registration is matched on, however it was written.

    Stripping spaces and dashes was not enough. The official plate pads the
    trailing number to four digits and the district to two — MP44ZD0471 — and
    that is exactly what AirFi's trackers send, while the office's fleet list
    dropped the zero on 15 buses (MP44ZD471). The two never matched: the ping
    was stored, and the bus it belonged to showed nothing.

    Padding is applied only when a series letter separates district from
    number. Without one (RJ14123) the boundary is genuinely ambiguous, and
    guessing wrong would merge two real vehicles — so those are left as written.
    Bare fleet numbers like "1217" do not match at all and pass through."""
    n = (s or "").upper().replace(" ", "").replace("-", "")
    m = _REG_RX.match(n)
    if not m:
        return n
    state, district, series, number = m.groups()
    return state + district.zfill(2) + series + number.zfill(4)


bustime_store.set_norm(norm_reg)


def iso_ms(s):
    try:
        return int(datetime.fromisoformat(str(s).replace("Z", "+00:00")).timestamp() * 1000)
    except Exception:
        return int(time.time() * 1000)


def _ist_hour(ms):
    return int(((ms / 1000 + 5.5 * 3600) % 86400) // 3600)

def _gps_load_row(reg, data):
    """Load one persisted position into LIVE_GPS under today's match key.

    Rows written before norm_reg() padded registrations are keyed the old way.
    Re-keying on load means nothing already stored is stranded under a key
    nobody looks up any more; where both spellings exist, the newer ping wins."""
    try:
        rec = json.loads(data)
    except Exception:
        return
    key = norm_reg(reg)
    have = LIVE_GPS.get(key)
    if have is None or (rec.get("lastPing") or 0) >= (have.get("lastPing") or 0):
        LIVE_GPS[key] = rec


def _gps_hydrate():
    """Serverless-safe refresh: reload the latest positions from the persisted
    `gpslive` store into LIVE_GPS. On a single long-lived process this is a no-op
    after startup, but on serverless (Vercel) each request may hit a fresh
    container whose in-memory LIVE_GPS is empty — so ingest's delta calc and the
    /gps read endpoints must re-read the source of truth (Turso) every request."""
    try:
        c = db()
        rows = c.execute("SELECT reg,data FROM gpslive").fetchall()
        c.close()
        for reg, data in rows:
            _gps_load_row(reg, data)
    except Exception:
        pass


def _gps_reading_ok(v):
    """A tracker reading the server can keep: absent, or a finite number, sent as one or as text."""
    if v is None or v == "":
        return True
    try:
        return math.isfinite(float(v))
    except (TypeError, ValueError, OverflowError):
        return False


def ingest_gps(events):
    _gps_hydrate()           # see prior sample for overspeed/harshbrake/idle deltas
    accepted = 0
    refused = 0
    kept = []
    new_events = []          # safety/misuse events detected this batch
    for e in events or []:
        # A ping whose position, speed or odometer is not a finite number is refused and counted.
        # NaN or Infinity was kept as sent and reached every device as a bare NaN in gpsevents,
        # which is not JSON (server-bugs report, C2); a reading that is not a number at all, or a
        # ping that is not an object, raised and lost the whole batch.
        if not isinstance(e, dict) or not all(_gps_reading_ok(e.get(k))
                                              for k in ("lat", "lng", "speedKph", "odometerKm")):
            refused += 1
            continue
        src = e.get("vehicleReg") or e.get("deviceId")
        if src and not isinstance(src, str):
            # A registration (or device id) that is not text, a number or a list, made norm_reg raise,
            # and the whole batch was lost with it (V2's report). That ping alone is refused and counted.
            refused += 1
            continue
        reg = norm_reg(src)
        if not reg:
            continue
        spd = float(e.get("speedKph") or 0)
        ign = bool(e.get("ignition"))
        ts = iso_ms(e.get("timestamp"))
        lat, lng = e.get("lat"), e.get("lng")
        disp = (e.get("vehicleReg") or e.get("deviceId") or "").strip()
        p = LIVE_GPS.get(reg) or {}
        night = _ist_hour(ts) >= NIGHT_START_IST or _ist_hour(ts) < NIGHT_END_IST

        def mkev(t, v):
            new_events.append({"id": "ev-" + uuid.uuid4().hex[:10], "reg": disp or reg, "type": t,
                               "value": round(float(v), 1), "lat": lat, "lng": lng, "at": ts})
        # Overspeed — only on the transition into overspeed (one event per episode).
        if spd >= OVERSPEED_KPH and p.get("speedKph", 0) < OVERSPEED_KPH:
            mkev("overspeed", spd)
        # Harsh braking — large speed drop in a single interval.
        if p and (p.get("speedKph", 0) - spd) >= HARSH_DROP_KPH and spd < p.get("speedKph", 0):
            mkev("harshbrake", p.get("speedKph", 0) - spd)
        # Night movement — moving during the night window (debounced to 30 min).
        last_night = p.get("_lastNight", 0)
        if ign and spd > 5 and night and (ts - last_night) > 30 * 60 * 1000:
            mkev("night", spd); last_night = ts
        # Long idle — engine on, not moving, ≥ IDLE_MIN (one event per episode).
        idle_start, idle_logged = p.get("_idleStart"), p.get("_idleLogged", False)
        if ign and spd < 2:
            if not idle_start:
                idle_start = ts
            if not idle_logged and (ts - idle_start) >= IDLE_MIN * 60 * 1000:
                mkev("idle", (ts - idle_start) / 60000.0); idle_logged = True
        else:
            idle_start, idle_logged = None, False

        LIVE_GPS[reg] = {
            "lat": lat, "lng": lng, "speedKph": spd, "ignition": ign,
            "odometer": int(float(e.get("odometerKm") or 0)), "lastPing": ts,
            "deviceId": e.get("deviceId"), "reg": disp,
            "_idleStart": idle_start, "_idleLogged": idle_logged, "_lastNight": last_night,
        }
        accepted += 1
        kept.append(e)
    if new_events:
        with _lock:
            c = db()
            rev = _base_rev(c)
            now = now_ms()
            for ev in new_events:
                rev = _upsert_record(c, "gpsevents", ev["id"], ev, now, rev)
            c.commit(); c.close()
    # Persist latest positions so the live map survives a server restart/spin-down.
    if accepted:
        try:
            with _lock:
                c = db(); now2 = now_ms()
                for e in kept:
                    reg = norm_reg(e.get("vehicleReg") or e.get("deviceId"))
                    if reg and reg in LIVE_GPS:
                        c.execute("INSERT INTO gpslive(reg,data,at) VALUES(?,?,?) ON CONFLICT(reg) "
                                  "DO UPDATE SET data=excluded.data, at=excluded.at",
                                  (reg, json.dumps(LIVE_GPS[reg]), now2))
                c.commit(); c.close()
        except Exception:
            pass
        _bustime_keep(kept)
    return {"ok": True, "accepted": accepted, "events": len(new_events), "refused": refused}


def _bustime_keep(events):
    """Keep every position for bus timing (bt_pings, server-only, pruned after BUS_PING_DAYS).
    Never lets a failure reach /gps/ingest: AirFi retries on an error, and a retry storm over a
    feature table would cost the live GPS feed. One line is printed and the batch goes on."""
    try:
        by = {}
        for e in events or []:
            reg = norm_reg(e.get("vehicleReg") or e.get("deviceId"))
            try:
                lat, lng = float(e.get("lat")), float(e.get("lng"))
                speed = float(e.get("speedKph") or 0)
                # iso_ms() falls back to the server's clock; a position with an unreadable time would then
                # be stored as "now" and could fake a stop arrival, so it is skipped here instead.
                at = int(datetime.fromisoformat(str(e.get("timestamp")).replace("Z", "+00:00")).timestamp() * 1000)
            except (TypeError, ValueError, OverflowError):
                continue                             # one bad event never costs the rest of the batch
            if not reg or not (-90 <= lat <= 90 and -180 <= lng <= 180) or lat != lat or lng != lng:
                continue
            by.setdefault(reg, []).append((at, lat, lng, speed))
        if not by:
            return
        with _lock:
            c = db()
            try:
                bustime_store.add_batch(c, by)
            finally:
                c.close()
    except Exception as e:
        print("bus-timing: ping write skipped: %s" % type(e).__name__, flush=True)


def _load_live_gps():
    """Repopulate LIVE_GPS from the persisted store at startup, so a fresh process
    (Render cold start) still shows last-known positions before AirFi pushes again."""
    try:
        c = db()
        rows = c.execute("SELECT reg,data FROM gpslive").fetchall()
        c.close()
        for reg, data in rows:
            _gps_load_row(reg, data)
        if LIVE_GPS:
            print(f"Loaded {len(LIVE_GPS)} live GPS position(s) from store")
    except Exception as e:
        print("gpslive load skipped:", e)


# The push services browsers actually use. The server POSTs to whatever endpoint
# a subscription names, so an unchecked one let any login aim the server at an
# internal address and read, from the delivery count, whether it answered.
_PUSH_HOSTS = re.compile(r"^(fcm\.googleapis\.com|android\.googleapis\.com|updates\.push\.services\.mozilla\.com"
                         r"|[a-z0-9.-]+\.push\.services\.mozilla\.com|web\.push\.apple\.com"
                         r"|[a-z0-9.-]+\.push\.apple\.com|[a-z0-9.-]+\.notify\.windows\.com)$")


def valid_push_endpoint(ep):
    try:
        u = urllib.parse.urlparse(ep)
        port = u.port               # raises for one that is no port
    except Exception:
        return False
    return (u.scheme == "https" and not u.username and not u.password and port in (None, 443)
            and bool(_PUSH_HOSTS.match((u.hostname or "").lower())))


# ALERTS ON THE PHONE, FOR TWO THINGS (docs/v2/plan/saathi-next-follow-up-ui.md section 5): a bus that waits or is held at
# the gate, and one that is not safe to drive. To the owner's phones, and a supervisor's while they are checked in, that
# were switched on in the app; once for each event, and never to the person who did it.
ALERT_SEC = 5                       # for each phone, all at once: a save waits for this, and its phone for 15 seconds
ALERT_TTL_SEC = 3600                # a phone without signal, or asleep, still gets it for so long. By itself it would not
SHIFT_MS = 16 * 3600000
# The title and the text, in English and in Hindi: the bus by its number and nobody by name, since it lies on a locked phone
# for everybody to read.
_ALERTS = {
    "waiting": (("{bus} is waiting at the gate", "{failed}Let it go or hold it."),
                ("{bus} गेट पर रुकी है", "{failed}जाने दें या रोकें।")),
    "held": (("{bus} is held at the gate", "It stays until it is checked again."),
             ("{bus} गेट पर रोकी गई", "दोबारा जाँच होने तक नहीं जाएगी।")),
    "unsafe": (("{bus} is not safe to drive", "Reported by the crew."),
               ("{bus} चलाना सुरक्षित नहीं", "क्रू ने बताया है।")),
    "maybeUnsafe": (("{bus} may not be safe to drive", "Look at the driver's report."),
                    ("{bus} चलाना असुरक्षित हो सकता है", "ड्राइवर की रिपोर्ट देखें।")),
}


def alert_on(sub, lang, uid):
    """Tell this phone from now on, as this login and in this language. False when it is no address a browser gives.

    `mark` is the login's PIN of now, as a session has it: a new one ends the alerts, and a session that only ran out
    does not."""
    keys = sub.get("keys") if isinstance(sub, dict) else None
    if not isinstance(keys, dict):
        return False
    ep, keys = sub.get("endpoint"), {k: keys.get(k) for k in ("p256dh", "auth")}
    if not all(_text_ok(t) and len(t) <= 2000 for t in (ep, *keys.values())) or not valid_push_endpoint(ep):
        return False
    _session_secret()                   # as in _alert
    with _lock:
        c = db()
        try:
            row = c.execute("SELECT salt FROM users WHERE id=?", (uid,)).fetchone()
            c.execute("INSERT INTO alertsubs(endpoint,sub,uid,lang,mark,at) VALUES(?,?,?,?,?,?) ON CONFLICT(endpoint) "
                      "DO UPDATE SET sub=excluded.sub, uid=excluded.uid, lang=excluded.lang, mark=excluded.mark, "
                      "at=excluded.at",
                      (ep, json.dumps({"endpoint": ep, "keys": keys}), uid, "hi" if lang == "hi" else "en",
                       _token_sig(uid, "push", row and row[0]), now_ms()))
            c.commit()
        finally:
            c.close()
    return True


def alert_off(ep, uid):
    """This login's phone, and nobody else's. One that is not there is off already."""
    if _text_ok(ep):
        with _lock:
            c = db()
            try:
                c.execute("DELETE FROM alertsubs WHERE endpoint=? AND uid=?", (ep, uid))
                c.commit()
            finally:
                c.close()


def _on_shift(c, uid):
    """Whether this login is checked in: the newest of its check-ins and check-outs is an "in" of less than 16 hours ago. A
    night shift past midnight counts, and a check-out that was forgotten does not.

    Looked for among the last 2,000 the server took, by the index the pull has, and in there by the server's stamp. With a
    year of attendance, 73,000 rows, that is 1.5 ms on Postgres; by the stamp alone it was 14 (25 Dec)."""
    now = now_ms()
    mine = _store_rows(c, "attendance",
                       "rev>=(SELECT MIN(rev) FROM (SELECT rev FROM records WHERE store='attendance' ORDER BY rev DESC "
                       "LIMIT 2000) AS late) AND updatedAt>=? AND %s(data, ?)>0" % _find(c),
                       (now - 86400000, _json_text(uid)), photos=False)
    last = max((a for a in mine.values() if a.get("userId") == uid and isinstance(a.get("at"), (int, float))),
               key=lambda a: a["at"], default={})
    return last.get("type") == "in" and now - last["at"] < SHIFT_MS


def _side_by_side(calls):
    """Make these calls at once, and wait ALERT_SEC for all of them together. One that takes longer goes on by itself, and
    one that fails says so in the log: whoever waits here has a save to answer."""
    def one(fn, *args):
        try:
            fn(*args)
        except Exception as e:
            print("alert: %s" % type(e).__name__)
    until, running = time.monotonic() + ALERT_SEC, []
    for a in calls:
        t = threading.Thread(target=one, args=a, daemon=True)
        try:
            t.start()
            running.append(t)
        except RuntimeError as e:           # no thread to be had
            print("alert: %s" % e)
    for t in running:
        t.join(max(0, until - time.monotonic()))


def _gate_alert(check):
    """A check that was just sent to the office, or held. Whoever ran it, or decided it, knows."""
    if check.get("status") == "held":
        _alert("held", check, (check.get("decision") or {}).get("by"))
    else:
        _alert("waiting", check, check.get("userId"))


def _alert_text(kind, rec, reg, lang):
    """What one phone is sent. The first app's worker reads `title`, `body` and `url`. `event` and `id` are what the tap
    opens, and the two of one check share a `tag`, so that "held" takes the place of "waiting"."""
    hi = lang == "hi"
    n = len(_gate_failed(rec.get("items")))
    failed = "" if not n else (("%d चीज़ ठीक नहीं। " if n == 1 else "%d चीज़ें ठीक नहीं। ") if hi else
                               ("%d thing failed. " if n == 1 else "%d things failed. ")) % n
    bus = reg or ("एक बस" if hi else "A bus")
    title, text = (t.format(bus=bus, failed=failed) for t in _ALERTS[kind][1 if hi else 0])
    return {"title": title, "body": text, "event": kind, "id": rec["id"],
            "url": "%s?open=%s&id=%s" % ("/" if _next_at_root() else "/next/", kind,
                                         urllib.parse.quote(rec["id"], safe="")),
            "tag": ("gate-" if kind in ("waiting", "held") else "report-") + rec["id"]}


def _alert(kind, rec, by=None, test_of=None):
    """Tell the phones of the owner, and of the supervisors who are checked in, of this check or report. Not those of `by`,
    who did it. (The older app's test: a word to the phones of `test_of`, and to nobody else.) How many took it.

    A phone's row goes when its login does, or has another role or PIN than when it was switched on, and when the service
    says that the phone is gone. Nothing is tried again: the Inbox has it. And nothing in here costs anybody their save."""
    try:
        pem = _WEBPUSH and _vapid_pem_path()
        if not pem:
            return 0
        dead, to, on = [], [], {}
        _session_secret()           # for the marks. Before the lock, which a server that just started takes to read it
        with _lock:
            c = db()
            try:
                for ep, sub, uid, lang, mark, role, salt, off in c.execute(
                        "SELECT a.endpoint,a.sub,a.uid,a.lang,a.mark,u.role,u.salt,d.id FROM alertsubs a "
                        "LEFT JOIN users u ON u.id=a.uid LEFT JOIN disabledlogins d ON d.id=a.uid").fetchall():
                    if role not in MANAGER_ROLES or off or not _secret_eq(mark or "", _token_sig(uid, "push", salt)):
                        dead.append(ep)
                        continue
                    if uid not in on:
                        on[uid] = uid == test_of if test_of else uid != by and (role == "owner" or _on_shift(c, uid))
                    if on[uid]:
                        to.append((ep, sub, lang))
                reg = rec.get("regNo")
                if to and not reg and _text_ok(rec.get("busId")):
                    bus = _store_rows(c, "buses", "id=?", (rec["busId"],), photos=False).get(rec["busId"])
                    reg = (bus or {}).get("regNo")
                _alert_rows_off(c, dead)
            finally:
                c.close()
        took, gone = [], []

        def send(ep, sub, lang):
            message = _alert_text(kind, rec, reg, lang) if not test_of else {
                "title": "Garage Saathi", "body": "Test alert. Alerts on this phone work.", "url": "/", "tag": "test"}
            try:
                webpush(subscription_info=json.loads(sub), data=json.dumps(message), vapid_private_key=pem,
                        vapid_claims={"sub": VAPID_SUBJECT}, timeout=ALERT_SEC, ttl=ALERT_TTL_SEC,
                        headers={"Urgency": "high"})
                took.append(ep)
            except Exception as e:
                code = getattr(getattr(e, "response", None), "status_code", None)
                if code in (404, 410):      # gone/expired: drop the dead subscription
                    gone.append(ep)
                else:
                    print("alert %s: not taken (%s)" % (kind, code or type(e).__name__))
        _side_by_side([(send,) + t for t in to])
        if gone:
            with _lock:
                c = db()
                try:
                    _alert_rows_off(c, list(gone))
                finally:
                    c.close()
        return len(took)
    except Exception as e:
        print("alert %s: %s" % (kind, type(e).__name__))
        return 0


def _alert_rows_off(c, eps):
    for ep in eps:
        c.execute("DELETE FROM alertsubs WHERE endpoint=?", (ep,))
    if eps:
        c.commit()


def gps_telemetry(bus_id, odo, reg=None):
    # Prefer REAL provider data once AirFi is pushing it for this registration.
    live = LIVE_GPS.get(norm_reg(reg))
    if live:
        return {"busId": bus_id, "source": "provider", **live}
    # Otherwise fall back to the local simulator so the app is demo-able offline.
    t = time.time()
    with _lock:
        st = GPS_STATE.get(bus_id)
        if not st:
            st = {"t0": t, "odo0": float(odo or 0)}
            GPS_STATE[bus_id] = st
    elapsed = t - st["t0"]
    phase = (int(hashlib.sha256(bus_id.encode()).hexdigest(), 16) % 360) * math.pi / 180
    speed = max(0.0, 46 * math.sin(elapsed / 40.0 + phase))          # km/h, 0 = parked
    odometer = int(st["odo0"] + (elapsed / 3600.0) * 230)
    lat = JAIPUR[0] + 0.02 * math.sin(elapsed / 120.0 + phase)
    lng = JAIPUR[1] + 0.02 * math.cos(elapsed / 120.0 + phase)
    return {"busId": bus_id, "source": "simulated", "lat": round(lat, 5), "lng": round(lng, 5),
            "speedKph": round(speed, 1), "ignition": speed > 1,
            "odometer": odometer, "lastPing": int(t * 1000)}


# The AI advisor is an owner/supervisor screen, and every call is billed to the
# operator's key. Any login could use it as a general proxy, with any model.
# Opus by the owner's decision (18 Oct 2026): every AI call in the app uses it. AI_MODEL overrides.
AI_MODEL = os.environ.get("AI_MODEL", "").strip() or "claude-opus-5-5"
AI_DAILY_LIMIT = int(os.environ.get("AI_DAILY_LIMIT", "60"))


def ai_allowed(user):
    """None if this user may make one more AI call today (and counts it), else why not."""
    if user.get("role") not in ("owner", "supervisor"):
        return "forbidden"
    key = "%s:%s" % (user["id"], datetime.utcnow().strftime("%Y-%m-%d"))
    with _lock:
        c = db()
        row = c.execute("SELECT n FROM aiusage WHERE k=?", (key,)).fetchone()
        n = int(row[0]) if row else 0
        if n >= AI_DAILY_LIMIT:
            c.close()
            return "daily AI limit reached"
        c.execute("INSERT INTO aiusage(k,n) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET n=excluded.n", (key, n + 1))
        c.commit()
        c.close()
    return None


def _rate_ok(user_id, bucket):
    """(True, 0) when this request may proceed, else (False, seconds to wait).

    FAILS OPEN, deliberately. A limiter that refuses work because its own
    counter table hiccuped would turn a database blip into a yard that cannot
    release a bus — which is a worse outage than the cost it exists to cap. If
    the check cannot run, the request goes through and the reason is logged.

    One extra round-trip per sync request is the price. At a tick every four
    seconds per device that is cheap next to an unbounded retry loop.
    """
    if RATE_LIMIT_OFF or not user_id:
        return True, 0
    cap, window = (RL_SYNC_PER_MIN, 60) if bucket == "sync" else (RL_UPLOAD_PER_HOUR, 3600)
    if cap <= 0:
        return True, 0
    now = int(time.time())
    win = now // window
    key = "%s:%s:%d" % (bucket, user_id, win)
    try:
        with _lock:
            c = db()
            row = c.execute("SELECT n FROM ratelimit WHERE k=?", (key,)).fetchone()
            n = int(row[0]) if row else 0
            if n >= cap:
                c.close()
                return False, max(1, (win + 1) * window - now)
            c.execute("INSERT INTO ratelimit(k,n,win) VALUES(?,?,?) "
                      "ON CONFLICT(k) DO UPDATE SET n=excluded.n", (key, n + 1, win))
            # Sweep spent windows occasionally instead of on a schedule nobody
            # runs. Only on the first request of a window, and only sometimes,
            # so the delete is rare rather than per-request.
            if n == 0 and (now % 101) < 4:
                c.execute("DELETE FROM ratelimit WHERE win < ?", (win - 2,))
            c.commit()
            c.close()
        return True, 0
    except Exception as e:
        print("rate limit check failed, allowing the request: %s: %s" % (type(e).__name__, _redact(e)))
        return True, 0


_UPLOAD_NAME = re.compile(r"^[0-9a-f]{32}\.(jpg|png|pdf)$")
# What an upload may be, told by its first bytes and not by the data URL's
# label: a camera or gallery picture (JPEG/PNG), or a PDF such as a DigiLocker
# licence. Anything else was stored as ".jpg" before, whatever it really was.
_UPLOAD_KINDS = ((b"\xff\xd8\xff", "jpg", "image/jpeg"),
                 (b"\x89PNG\r\n\x1a\n", "png", "image/png"),
                 (b"%PDF-", "pdf", "application/pdf"))
UPLOAD_CTYPES = {ext: ctype for _, ext, ctype in _UPLOAD_KINDS}


def _photo_key():
    """What a picture pass is signed with: a key made from the photo store's own secret, which every container has in its
    environment, so that a picture costs no database connection. The deployment's kind is part of it: a preview given the
    store's keys has logins of its own, and what they open there must open nothing here. With no store (a disk of our own),
    from the session secret."""
    own = "%s|%s" % (os.environ.get("VERCEL_ENV", ""), R2_SECRET_KEY) if _USE_R2 else _session_secret()
    return hashlib.sha256(("picture pass|" + own).encode()).digest()


def read_photo(name):
    """(bytes, type) of one upload by the name this server gave it, wherever it lies. Raises photo_store.NotThere or
    photo_store.NoAnswer."""
    if not _UPLOAD_NAME.match(name):
        raise photo_store.NotThere(name)
    ctype = UPLOAD_CTYPES[name.rsplit(".", 1)[1]]
    if _USE_R2:
        try:
            return photo_store.read(R2_ACCOUNT_ID, R2_BUCKET, R2_ACCESS_KEY, R2_SECRET_KEY, name), ctype
        except photo_store.NotThere:
            pass                                # it may lie on the disk: save_upload falls back to it
        except photo_store.NoAnswer as e:
            # As long as the bucket is open to all, a picture is not lost to a fault of this door: it is read by the public
            # address, and the server's log says so. No such line for some days is what shows the bucket can be closed.
            raw = photo_store.read_public(R2_PUBLIC_URL, name)
            if raw is None:
                raise
            print("photo store: %s; read by its public address" % e)
            return raw, ctype
    try:
        with open(os.path.join(UPLOADS, name), "rb") as f:
            return f.read(), ctype
    except OSError:
        raise photo_store.NotThere(name) from None


def own_photo_name(address):
    """The name of one of our uploads out of its stored address, or None for anybody else's address."""
    if not isinstance(address, str):
        return None
    ours = R2_PUBLIC_URL and address.startswith(R2_PUBLIC_URL + "/")
    m = re.match(r"^(?:https?://[^/?#]+)?/(?:uploads|photos)/([^/?#]+)$", address)
    name = address[len(R2_PUBLIC_URL) + 1:] if ours else m.group(1) if m else ""
    return name if _UPLOAD_NAME.match(name) else None


def _own_photo(address):
    """read_photo() for a stored address: (bytes, type), or None when the address is not one of ours. For what reads a
    picture on this server, which must not need the store's public address (gate_ai.READ)."""
    name = own_photo_name(address)
    return read_photo(name) if name else None


gate_ai.READ = _own_photo


def _claim_photo_get(url, timeout):
    """A claim's attachment (claim_mail.load_attachment), through the photo store's private interface."""
    try:
        got = _own_photo(url)
    except (photo_store.NotThere, photo_store.NoAnswer) as e:
        raise OSError(type(e).__name__) from None
    return got if got else claim_mail._http_get(url, timeout)


def delete_uploads(urls, actor=None):
    """Remove uploaded images for good: a replaced document photo, a removed
    document, a crew member removed from the register. How many there were.

    Nothing ever deleted an upload, so an Aadhaar or licence photo stayed
    reachable at its link after the person and their record were gone. Only
    names this server generated are touched. The change log says who did it, one
    line for each: a picture is no record, and it cannot be had back."""
    gone = []
    for url in urls or []:
        if not isinstance(url, str):
            continue
        name = url.rsplit("/", 1)[-1].split("?", 1)[0]
        if not _UPLOAD_NAME.match(name):
            continue
        if _USE_R2 and R2_PUBLIC_URL and url.startswith(R2_PUBLIC_URL.rstrip("/") + "/"):
            try:
                _r2_client().delete_object(Bucket=R2_BUCKET, Key=name)
                gone.append(name)
            except Exception as e:
                print("R2 delete failed:", _redact(e))
            continue
        if "/uploads/" in url:
            fp = os.path.join(UPLOADS, name)
            if os.path.isfile(fp):
                try:
                    os.remove(fp)
                    gone.append(name)
                except OSError:
                    pass
    if actor and gone:
        with _lock:
            c = db()
            _write_log(c, [_log_line(actor, "uploads", name, "delete", {}, {"photo": ["/uploads/" + name, None]}) for name in gone])
            c.commit()
            c.close()
    return len(gone)


def save_upload(data_url, host, proto="http"):
    """Store one upload and return {"url"}, or {"error"} when it is not a JPEG,
    PNG or PDF."""
    _head, _, b64 = data_url.partition(",")
    try:
        raw = base64.b64decode(b64, validate=True)
    except Exception:
        return {"error": "not valid base64"}
    kind = next((k for k in _UPLOAD_KINDS if raw.startswith(k[0])), None)
    if not kind:
        return {"error": "only JPEG, PNG or PDF files can be uploaded"}
    _, ext, ctype = kind
    name = uuid.uuid4().hex + "." + ext
    # Cloudflare R2 (free, persistent) when configured — the image lives in object
    # storage and its permanent public URL syncs in the record. Falls back to local
    # disk otherwise (ephemeral on a free host).
    if _USE_R2:
        try:
            _r2_client().put_object(Bucket=R2_BUCKET, Key=name, Body=raw, ContentType=ctype)
            return {"url": f"{R2_PUBLIC_URL}/{name}"}
        except Exception as e:
            print("R2 upload failed:", _redact(e))
            _R2_PROBE.update(at=time.time(), ok=False, err=type(e).__name__)
    # Local disk is the fallback, and on a serverless host there is no writable
    # one: os.makedirs raised OSError, the request became a 500, and the app
    # quietly kept the picture inside the record instead. Say so rather than
    # crashing, so the client can tell somebody.
    try:
        os.makedirs(UPLOADS, exist_ok=True)
        with open(os.path.join(UPLOADS, name), "wb") as f:
            f.write(raw)
    except OSError as e:
        print("upload fallback failed:", _redact(e))
        return {"error": "photo storage unavailable on the server", "storage": True}
    # Must be HTTPS in production: the PWA is served over HTTPS (GitHub Pages), so
    # an http:// image URL is blocked as mixed content and the photo never shows.
    return {"url": f"{proto}://{host}/uploads/{name}"}


# --------------------------- eChallan lookup -------------------------------
# The upstream returns ~50 fields per challan with three spellings of most of
# them (fine_amount / fine_imposed / amount_of_fine_imposed, service_charge /
# service_charges, created_at / createdAt). Collapse that to the fields the app
# actually shows, and keep the two money figures strictly apart:
#
#   fine     — what is owed to the government. This is the liability.
#   payable  — what eChallan.app bills to settle it through their platform,
#              i.e. fine + their service charge + GST.
#
# A Rs 200 speeding fine comes back as Rs 1,144 payable (Rs 800 service charge +
# Rs 144 GST). Showing the payable figure as "outstanding fines" would overstate
# what the operator owes by ~5x, so both are carried through and labelled.
def _norm_challan(c):
    def num(*keys):
        for k in keys:
            v = c.get(k)
            if v not in (None, ""):
                try:
                    return float(v)
                except (TypeError, ValueError):
                    continue
        return 0.0
    offences = [o.get("name") or o.get("act") or "" for o in (c.get("offence_details") or [])]
    return {
        "challanNo": c.get("challan_no") or c.get("_id"),     # the reconciliation key
        "rc": c.get("rc_no") or c.get("VRN"),
        "date": c.get("challan_date_time") or c.get("original_date_string"),
        "status": c.get("challan_status") or "Unknown",
        "fine": num("fine_imposed", "fine_amount", "amount_of_fine_imposed"),
        "payable": num("total_payable", "total_amount", "display_total"),
        "serviceCharge": num("service_charge", "service_charges"),
        "gst": num("gst_amount"),
        "offence": "; ".join([o for o in offences if o]) or None,
        "place": c.get("challan_place"),
        "state": c.get("state_code"),
        "department": c.get("department"),
        "courtName": c.get("court_name"),
        "sentToCourt": (c.get("sent_to_reg_court") == "Yes") or (c.get("sent_to_virtual_court") == "Yes"),
        "accused": c.get("name_of_violator") or c.get("owner_name"),
        "offlinePayable": bool(c.get("is_offline_payable")),
    }


# --------------------------- Odometer capture ------------------------------
# The problem this solves: every one of the 89 buses carries odometer 0, so
# cost-per-km — the owner's headline maintenance number — has never had anything
# to compute from. Nobody types a reading into an app during a shift. They will
# photograph a dashboard, which is why capture starts from an image and the
# transport (WhatsApp, or the test endpoint) is kept separate from the logic.
#
# Accuracy matters more than coverage here. A misread that turns 45,218 into
# 452,180 silently corrupts cost-per-km for the life of the bus, and nobody would
# notice for months. So every reading is validated against the previous one, an
# implausible jump is held rather than written, and the raw model output is kept
# alongside the number so any figure can be traced back to the photo it came from.

ODO_MAX_DAILY_KM = float(os.environ.get("ODO_MAX_DAILY_KM", "1600"))   # long-haul night runs are ~550 km

# Reading a dashboard is a vision-language job, not OCR: a cluster shows the
# speedometer, trip meter and fuel gauge alongside the odometer, and a plain OCR
# engine returns all of them with no idea which is which. So this needs a model
# that understands "the odometer, not the trip meter" — but it does not need any
# PARTICULAR one, and the cheapest key the operator already has should win.
#
# Three adapters cover essentially every option:
#   anthropic  — Claude
#   gemini     — Google AI Studio keys
#   openai     — anything speaking the OpenAI chat-completions shape, which is
#                OpenAI, OpenRouter, Groq, Together, DeepInfra, and a local
#                Ollama, by pointing VISION_BASE at it
#
# Set VISION_PROVIDER + VISION_KEY + VISION_MODEL. If they are unset the server
# falls back to ANTHROPIC_API_KEY so nothing that already worked stops working.
VISION_PROVIDER = os.environ.get("VISION_PROVIDER", "").strip().lower()
VISION_KEY = os.environ.get("VISION_KEY", "").strip()
VISION_MODEL = os.environ.get("VISION_MODEL", "").strip()
VISION_BASE = os.environ.get("VISION_BASE", "").strip().rstrip("/")

_VISION_DEFAULT_MODEL = {
    "anthropic": AI_MODEL,
    "gemini": "gemini-2.5-flash",
    "openai": "gpt-4o-mini",
}


def vision_config():
    """Resolve the provider actually in effect, so /health can report it and the
    operator can see which key is being used without reading the logs."""
    # Anthropic (Opus) first whenever its key is set, by the owner's decision of 18 Oct 2026; the
    # VISION_* provider stays as the fallback. A VISION_MODEL naming another provider's model
    # (gemini-2.5-flash) is never sent to Anthropic.
    if ANTHROPIC_API_KEY:
        own = VISION_MODEL if VISION_MODEL.startswith("claude-") else ""
        return "anthropic", ANTHROPIC_API_KEY, (own or _VISION_DEFAULT_MODEL["anthropic"])
    if VISION_PROVIDER and VISION_KEY:
        return VISION_PROVIDER, VISION_KEY, (VISION_MODEL or _VISION_DEFAULT_MODEL.get(VISION_PROVIDER, ""))
    return "", "", ""


# WhatsApp Cloud API. All four are needed for the live transport; without them
# the odometer flow still works through /odometer/submit, which is how the pilot
# is measured before Meta approves the Business account.
WA_TOKEN = os.environ.get("WA_TOKEN", "")               # permanent system-user token
WA_PHONE_ID = os.environ.get("WA_PHONE_ID", "")         # sender phone-number id
WA_VERIFY_TOKEN = os.environ.get("WA_VERIFY_TOKEN", "") # echoed back on webhook setup
WA_APP_SECRET = os.environ.get("WA_APP_SECRET", "")     # validates X-Hub-Signature-256
WA_ALLOW_UNSIGNED = os.environ.get("WA_ALLOW_UNSIGNED", "") == "1"   # local testing only
WA_PROMPT_TEMPLATE = os.environ.get("WA_PROMPT_TEMPLATE", "")   # approved template for out-of-window sends
WA_TEMPLATE_LANG = os.environ.get("WA_TEMPLATE_LANG", "en")
# The insurance reminders (insurance_tick): their approved template, and who gets
# them, comma-separated numbers with the country code.
WA_INSURANCE_TEMPLATE = os.environ.get("WA_INSURANCE_TEMPLATE", "")
INSURANCE_WA_TO = os.environ.get("INSURANCE_WA_TO", "")


def wa_send(to, text, last_inbound_ms=None):
    """Reply to a driver.

    Branches on the 24-hour service window rather than sending and hoping. Meta
    rejects free-form text outside it, and repeatedly retrying a rejected send is
    what gets a sender's quality rating downgraded — so outside the window this
    falls back to the approved prompt template instead. Ported understanding from
    the Zappie codebase's inbox_policy; the original server sent free-form
    unconditionally, which would have failed silently for any driver who had not
    messaged in a day.
    """
    if not (WA_TOKEN and WA_PHONE_ID):
        return False
    try:
        if last_inbound_ms is None or wa_client.can_send_freeform(last_inbound_ms, now_ms()):
            wa_client.send_text(WA_TOKEN, WA_PHONE_ID, to, text)
        elif WA_PROMPT_TEMPLATE:
            wa_client.send_template(WA_TOKEN, WA_PHONE_ID, to, WA_PROMPT_TEMPLATE, WA_TEMPLATE_LANG)
        else:
            return False
        return True
    except wa_client.WAError:
        return False


def wa_prompt_odometer(to):
    """Business-initiated shift-end prompt. Always a template — by definition the
    driver has not just messaged us, so the window is shut."""
    if not (WA_TOKEN and WA_PHONE_ID and WA_PROMPT_TEMPLATE):
        return False
    try:
        wa_client.send_template(WA_TOKEN, WA_PHONE_ID, to, WA_PROMPT_TEMPLATE, WA_TEMPLATE_LANG)
        return True
    except wa_client.WAError:
        return False


# ----------------------------- insurance: which buses run, and the reminders --
# insurance-tracker-owner-answers.md §1 and §5. The rules are insurance_jobs'; this
# is the part that needs the database, the GPS feed and WhatsApp.

def _insurance_active(now):
    """(the buses in service, the live bus records, the live policy records)."""
    _gps_hydrate()
    # Only the last ACTIVE_DAYS of fills and trips can say that a bus runs, and a record is not written before the day it
    # is about but for a trip planned ahead: so twice that many days are read, not every fill and trip there ever was.
    since = now - 2 * insurance_jobs.ACTIVE_DAYS * insurance_jobs.DAY_MS
    late = ("updatedAt>=?", (since,))
    with _lock:
        c = db()
        try:
            rows = {st: [dict(d, id=rid) for rid, d in _store_rows(c, st, *which, photos=False).items()]
                    for st, which in (("buses", ()), ("fuel", late), ("rbassign", late), ("policies", ()))}
        finally:
            c.close()
    gps = [{"reg": v.get("reg") or k, "lastPing": v.get("lastPing")} for k, v in list(LIVE_GPS.items())]
    active = insurance_jobs.active_buses(rows["buses"], rows["fuel"], rows["rbassign"], gps, now,
                                         off=insurance_jobs.marked_off(rows["policies"]))
    return active, rows["buses"], rows["policies"]


def insurance_active(me):
    """GET /insurance/active -> (status, body): the buses in service, for the logins that keep the policies."""
    if not me:
        return 401, {"error": "unauthorized"}
    if not v2_perms.may_insure(me.get("role")):
        return 403, {"error": "forbidden"}
    now = now_ms()
    return 200, {"asOf": now, "days": insurance_jobs.ACTIVE_DAYS, "buses": _insurance_active(now)[0]}


def insurance_wa_set():
    """Can the insurance reminders go out at all?"""
    return bool(WA_TOKEN and WA_PHONE_ID and WA_INSURANCE_TEMPLATE and insurance_jobs.recipients(INSURANCE_WA_TO)[0])


# What was sent lives in `sys`, the server's private key/value table, as a claim's
# send lock does: /pull reads only `records`, so no device ever receives it. One row
# per (bus, expiry, threshold), holding who it reached, as a digest of the number.
# Per recipient, because one number failing must neither lose its reminder nor send
# the other person theirs again every ten minutes.
_INS_SENT = "insremind:"
_INS_FAILS = "insremindfail:"             # + a recipient's digest: how many sends to them failed on one day (IST)
_INS_TRIES_A_DAY = 3                      # a wrong number or a paused template is not asked every ten minutes
_INS_LOCK = "insremindlock"
_INS_LOCK_TTL_MS = 6 * 60 * 1000          # longer than the host lets one request run


def _insurance_sent(c):
    """{reminder key: {recipient digest: ms}}"""
    out = {}
    for k, v in c.execute("SELECT k,v FROM sys WHERE k LIKE ?", (_INS_SENT + "%",)).fetchall():
        try:
            got = json.loads(v)
        except Exception:
            got = None
        out[k[len(_INS_SENT):]] = got if isinstance(got, dict) else {}
    return out


def _insurance_record_sent(keys, who, now):
    """`keys` reached `who`. Called only once WhatsApp has accepted the message."""
    with _lock:
        c = db()
        try:
            log = _insurance_sent(c)
            for key in keys:
                c.execute("INSERT INTO sys(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v",
                          (_INS_SENT + key, json.dumps(dict(log.get(key) or {}, **{who: now}))))
            c.commit()
        finally:
            c.close()


def _insurance_fails(who, now, failed=False):
    """How many sends to `who` have failed today (IST), after adding this one if it `failed`. Yesterday's row is
    written over, so there is one row a recipient."""
    day = claim_mail.iso_day(now)
    with _lock:
        c = db()
        try:
            row = c.execute("SELECT v FROM sys WHERE k=?", (_INS_FAILS + who,)).fetchone()
            was, _, n = str(row[0]).partition(" ") if row else ("", "", "")
            n = (int(n) if was == day and n.isdigit() else 0) + (1 if failed else 0)
            if failed:
                c.execute("INSERT INTO sys(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v",
                          (_INS_FAILS + who, "%s %d" % (day, n)))
                c.commit()
            return n
        finally:
            c.close()


def _insurance_lock(mine, now):
    """One run at a time: a press while the scheduler's run is sending would send everything twice."""
    with _lock:
        c = db()
        try:
            row = c.execute("SELECT v FROM sys WHERE k=?", (_INS_LOCK,)).fetchone()
            if row and now - int(str(row[0]).split(" ")[0]) > _INS_LOCK_TTL_MS:      # a run that died holding it
                c.execute("DELETE FROM sys WHERE k=? AND v=?", (_INS_LOCK, row[0]))
            c.execute("INSERT INTO sys(k,v) VALUES(?,?) ON CONFLICT(k) DO NOTHING", (_INS_LOCK, mine))
            c.commit()
            return c.execute("SELECT v FROM sys WHERE k=?", (_INS_LOCK,)).fetchone()[0] == mine
        finally:
            c.close()


def _insurance_unlock(mine):
    with _lock:
        c = db()
        try:
            c.execute("DELETE FROM sys WHERE k=? AND v=?", (_INS_LOCK, mine))
            c.commit()
        finally:
            c.close()


def insurance_tick(now=None, send=None):
    """POST /ai/insurance -> (status, body): the WhatsApp reminders due now, one message to each recipient.

    The answer is counts only, since the scheduler prints it in its log."""
    to, bad = insurance_jobs.recipients(INSURANCE_WA_TO)
    if not insurance_wa_set():
        return 200, {"ok": True, "configured": False}
    now = now or now_ms()
    send = send or wa_client.send_template
    out = {"ok": True, "configured": True, "due": 0, "sent": 0, "failed": 0}
    if bad:
        out["badNumbers"] = bad            # an entry in INSURANCE_WA_TO that is not a number reaches nobody
    if not insurance_jobs.in_send_window(now):
        return 200, dict(out, why="outside 09:00 to 20:00 IST")
    mine = "%d %s" % (now, uuid.uuid4().hex)
    if not _insurance_lock(mine, now):
        return 200, dict(out, why="another run is sending")
    try:
        active, buses, policies = _insurance_active(now)
        # A bus marked not on the road has no policy to renew, whatever its paper says (contract §4.1.6, step 1).
        off = insurance_jobs.marked_off(policies)
        active = [a for a in active if a["busId"] not in off]
        with _lock:
            c = db()
            try:
                log = _insurance_sent(c)
            finally:
                c.close()
        for n, number in enumerate(to, 1):
            who = hashlib.sha256(number.encode()).hexdigest()[:16]
            due = insurance_jobs.due_reminders(active, buses, {k for k, got in log.items() if who in got}, now)
            out["due"] = max(out["due"], len(due))
            if not due:
                continue
            if _insurance_fails(who, now) >= _INS_TRIES_A_DAY:
                print("insurance reminder: recipient %d of %d not tried: %d sends failed today, again tomorrow"
                      % (n, len(to), _INS_TRIES_A_DAY), flush=True)
                # Not reached, but nothing NEW failed: counted apart so the scheduler's run is not red all day
                # for one wrong number. The run where the third send failed was 502 and said so once.
                out["gaveUp"] = out.get("gaveUp", 0) + 1
                continue
            batch, params = insurance_jobs.one_message(due)
            try:
                send(WA_TOKEN, WA_PHONE_ID, number, WA_INSURANCE_TEMPLATE, WA_TEMPLATE_LANG, body_params=params)
            except Exception as e:
                # Which recipient by its place in the list, and Meta's reason without any long number in it.
                print("insurance reminder: recipient %d of %d not sent: %s"
                      % (n, len(to), re.sub(r"\d{5,}", "#", str(e))[:200]), flush=True)
                _insurance_fails(who, now, failed=True)
                out["failed"] += 1
                continue
            _insurance_record_sent([d["key"] for d in batch], who, now)
            out["sent"] += 1
    finally:
        _insurance_unlock(mine)
    # Not 200 when a send failed IN THIS RUN: the scheduler's run goes red. The next one tries again, up to
    # _INS_TRIES_A_DAY failures a day for each recipient; one that has used them is "gaveUp" until tomorrow, 200.
    return (502 if out["failed"] else 200), dict(out, ok=not out["failed"])


def _wa_last_inbound(phone):
    """When this number last wrote to us, which decides free-form vs template."""
    tail = re.sub(r"\D", "", phone or "")[-10:]
    with _lock:
        c = db()
        row = c.execute("SELECT data FROM records WHERE store='waconv' AND id=?", (tail,)).fetchone()
        c.close()
    if not row:
        return None
    try:
        return json.loads(row[0]).get("lastInboundAt")
    except Exception:
        return None


def _wa_note_inbound(phone, wa_message_id):
    tail = re.sub(r"\D", "", phone or "")[-10:]
    now = now_ms()
    rec = {"id": tail, "phone": tail, "lastInboundAt": now,
           "lastMessageId": wa_message_id, "updatedAt": now}
    with _lock:
        c = db()
        rev = _base_rev(c)
        _upsert_record(c, "waconv", tail, rec, now, rev)
        c.commit(); c.close()


def _wa_handle(body):
    """Process one webhook delivery off the request thread.

    Async because OCR takes seconds and Meta times the webhook out at 20 — a slow
    reply is retried, and the driver would get the same answer twice.
    """
    try:
        for entry in wa_client.extract_entries(body):
            for raw in entry.get("messages", []):
                msg = wa_client.normalize_message(raw)
                frm = msg.get("from") or ""
                if not frm:
                    continue
                # Record the inbound BEFORE replying: it opens the service window,
                # and the reply itself depends on that window being known open.
                _wa_note_inbound(frm, msg.get("id"))
                if msg.get("id"):
                    wa_client.mark_read(WA_TOKEN, WA_PHONE_ID, msg["id"])
                last = _wa_last_inbound(frm)

                if msg["type"] == "image" and msg.get("media_id"):
                    try:
                        img = wa_client.media_data_url(WA_TOKEN, msg["media_id"])
                    except wa_client.WAError:
                        wa_send(frm, "Photo nahi mila. Dobara bhejein.", last)
                        continue
                    res = odometer_submit(frm, img, source="whatsapp")
                    wa_send(frm, res.get("reply") or "Ho gaya.", last)
                else:
                    wa_send(frm, "Meter ka photo bhejein — bas photo, aur kuch nahi.", last)
    except Exception:
        pass
    finally:
        # Off the request thread, so no request's end hands this thread's
        # connection back (_PgConn.MAX_OPEN counts it until then).
        _release_db()


def bus_by_phone(phone):
    """Find the bus whose crew phone matches. Last 10 digits, so +91/0 prefixes
    and spacing don't matter — crew give their number a different way each time."""
    tail = re.sub(r"\D", "", phone or "")[-10:]
    if len(tail) < 10:
        return None
    with _lock:
        c = db()
        rows = c.execute("SELECT id,data FROM records WHERE store='buses'").fetchall()
        crew = c.execute("SELECT %s FROM records WHERE store='drivers'" % _no_photos(c)).fetchall()
        c.close()
    buses = {}
    for rid, raw in rows:
        try:
            b = json.loads(raw)
        except Exception:
            continue
        if isinstance(b, dict) and not b.get("_deleted"):
            buses[rid] = b
    # The crew bank decides who crews which bus, and it follows people when they
    # leave, are archived or move. buses.crewPhone is a copy made once from the
    # route sheet and never updated, so a driver who left kept writing his old
    # bus's odometer. An active crew member with this number on a bus wins; a
    # number that belongs only to crew who have left binds nothing.
    departed = False
    for raw, in crew:
        try:
            d = json.loads(raw)
        except Exception:
            continue
        if not isinstance(d, dict) or re.sub(r"\D", "", str(d.get("phone") or ""))[-10:] != tail:
            continue
        if d.get("_deleted") or d.get("status") in ("left", "archived"):
            departed = True
            continue
        if d.get("busId") in buses:
            return buses[d["busId"]]
    if departed:
        return None
    for b in buses.values():
        if re.sub(r"\D", "", str(b.get("crewPhone") or ""))[-10:] == tail:
            return b
    return None


ODO_PROMPT = (
    "This is a photo of a bus instrument cluster. Read the ODOMETER — the total "
    "distance travelled, in kilometres. Ignore the trip meter, speedometer, fuel "
    "gauge and any warning lights.\n"
    "Reply with ONLY the digits, no commas, no units, no explanation. "
    "If you cannot read the odometer clearly, reply with exactly: NONE"
)


def _post_json(url, payload, headers, timeout=45):
    req = urllib.request.Request(url, data=json.dumps(payload).encode(), method="POST",
                                 headers=dict(headers, **{"content-type": "application/json"}))
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read())


def vision_read_odometer(image_data_url):
    """Read the odometer from a dashboard photo. Returns (km:int|None, raw:str).

    Every adapter asks for a bare number or the literal word NONE. A model that
    hedges in prose ("it looks like around 45,000") yields a number that is not a
    reading, and writing that into the fleet record is worse than capturing
    nothing — so anything that isn't clean digits is treated as unreadable and the
    driver is asked again.
    """
    provider, key, model = vision_config()
    if not provider:
        return None, "no vision provider configured"
    try:
        header, b64 = image_data_url.split(",", 1)
        media = header.split(";")[0].split(":")[1] if ":" in header else "image/jpeg"
    except Exception:
        return None, "bad image"

    try:
        if provider == "anthropic":
            j = _post_json("https://api.anthropic.com/v1/messages", {
                "model": model, "max_tokens": 16,
                "messages": [{"role": "user", "content": [
                    {"type": "image", "source": {"type": "base64", "media_type": media, "data": b64}},
                    {"type": "text", "text": ODO_PROMPT}]}],
            }, {"x-api-key": key, "anthropic-version": "2023-06-01"})
            text = "".join(c.get("text", "") for c in (j.get("content") or [])).strip()

        elif provider == "gemini":
            base = VISION_BASE or "https://generativelanguage.googleapis.com/v1beta"
            # Key goes in the header, not the query string — a URL with a secret in
            # it ends up in proxy and access logs.
            j = _post_json(f"{base}/models/{model}:generateContent", {
                "contents": [{"parts": [
                    {"inline_data": {"mime_type": media, "data": b64}},
                    {"text": ODO_PROMPT}]}],
                "generationConfig": {"maxOutputTokens": 16},
            }, {"x-goog-api-key": key})
            cands = j.get("candidates") or []
            parts = (cands[0].get("content", {}).get("parts") or []) if cands else []
            text = "".join(p.get("text", "") for p in parts).strip()

        elif provider == "openai":
            # Also covers OpenRouter, Groq, Together, DeepInfra and a local Ollama —
            # they all speak this shape; only the base URL and model name change.
            base = VISION_BASE or "https://api.openai.com/v1"
            j = _post_json(f"{base}/chat/completions", {
                "model": model, "max_tokens": 16,
                "messages": [{"role": "user", "content": [
                    {"type": "text", "text": ODO_PROMPT},
                    {"type": "image_url", "image_url": {"url": image_data_url}}]}],
            }, {"authorization": f"Bearer {key}"})
            text = ((j.get("choices") or [{}])[0].get("message") or {}).get("content", "").strip()

        else:
            return None, f"unknown vision provider: {provider}"

    except urllib.error.HTTPError as e:
        # Surface the status — a 429 (out of quota) reads identically to a broken
        # key otherwise, and they need different fixes.
        return None, f"{provider} HTTP {e.code}"
    except Exception:
        return None, f"{provider} unreachable"

    digits = re.sub(r"\D", "", text or "")
    if not digits or "NONE" in (text or "").upper():
        return None, text or "empty response"
    return int(digits), text


def odometer_submit(phone, image_data_url, source="test", dry=False):
    """Core capture path, shared by the WhatsApp webhook and the test endpoint.

    Returns a dict with `status` — one of enrol / unreadable / held / accepted —
    and a `reply` written for a driver to read on a phone, in the register the
    crew actually use rather than app English.

    `dry` runs the read and the validation but writes nothing, so OCR accuracy can
    be measured against real photos without moving the fleet's odometers. The
    whole point of measuring first is to not corrupt the baseline while doing it.
    """
    bus = bus_by_phone(phone)
    if not bus:
        return {"status": "enrol", "reply":
                "Yeh number kisi bus se linked nahi hai. Office se apna number "
                "register karwayein."}

    km, raw = vision_read_odometer(image_data_url)
    if km is None:
        return {"status": "unreadable", "bus": bus.get("regNo"), "raw": raw, "reply":
                "Meter clear nahi dikha. Thoda paas se, seedha photo bhejein."}

    prev = int(bus.get("odometer") or 0)
    now = now_ms()
    wa = source == "whatsapp"
    log = {
        "id": "odo-" + uuid.uuid4().hex[:12],
        "busId": bus.get("id"), "reg": bus.get("regNo"),
        "km": km, "prevKm": prev, "delta": (km - prev) if prev else None,
        "phone": re.sub(r"\D", "", phone or "")[-10:],
        "raw": raw, "source": source, "at": now, "updatedAt": now,
        "status": "accepted",
    }

    # The owner marked this bus's meter as broken; nothing it shows is a reading.
    if bus.get("odoBroken"):
        log["status"] = "held-broken"
        if not dry:
            _write_odo_log(log)
        return {"status": "held", "bus": bus.get("regNo"), "km": km, "reply":
                f"{bus.get('regNo')}: meter kharab mark hai, reading darj nahi hui. Office ko batayein."}

    # A bus with no reading yet takes whatever the first message says as its
    # baseline, forever. From a phone that is for a person to confirm.
    if wa and not prev:
        log["status"] = "held-first"
        if not dry:
            _write_odo_log(log)
        return {"status": "held", "bus": bus.get("regNo"), "km": km, "reply":
                f"{bus.get('regNo')}: pehli reading {km:,} km. Office confirm karega."}

    # A reading that goes backwards is either a misread or the wrong bus. Never
    # write it — a decreasing odometer would make every downstream km figure
    # negative and is not recoverable once it has propagated to devices.
    if prev and km < prev:
        log["status"] = "held-backwards"
        if not dry:
            _write_odo_log(log)
        return {"status": "held", "bus": bus.get("regNo"), "km": km, "reply":
                f"{bus.get('regNo')}: {km:,} km pichhli reading ({prev:,} km) se kam hai. "
                "Office check karega. Dobara photo bhej sakte hain."}

    # A jump too large to be one day's running is held for a human rather than
    # written. This is the digit-slip case (45,218 read as 452,180) and it is the
    # one that would quietly poison cost-per-km for months.
    if prev and (km - prev) > ODO_MAX_DAILY_KM:
        log["status"] = "held-jump"
        if not dry:
            _write_odo_log(log)
        return {"status": "held", "bus": bus.get("regNo"), "km": km, "reply":
                f"{bus.get('regNo')}: {km:,} km — pichhli baar se {km - prev:,} km zyada. "
                "Office confirm karega."}

    # The per-message limit alone let repeated photos walk the odometer up
    # without bound, 1,600 km at a time. Over a day, from a phone, the total is
    # capped too: measured from the reading this bus had before its first
    # WhatsApp update in the last 24 hours.
    if wa and prev:
        base = prev
        with _lock:
            c = db()
            for raw, in c.execute("SELECT data FROM records WHERE store='odometerlogs'").fetchall():
                try:
                    lg = json.loads(raw)
                except Exception:
                    continue
                if (isinstance(lg, dict) and lg.get("busId") == bus.get("id") and lg.get("status") == "accepted"
                        and lg.get("source") == "whatsapp" and now - int(lg.get("at") or 0) < 86400000
                        and lg.get("prevKm")):
                    base = min(base, int(lg["prevKm"]))
            c.close()
        if km - base > ODO_MAX_DAILY_KM:
            log["status"] = "held-daily"
            if not dry:
                _write_odo_log(log)
            return {"status": "held", "bus": bus.get("regNo"), "km": km, "reply":
                    f"{bus.get('regNo')}: aaj ki readings milakar {km - base:,} km ho gaye. Office confirm karega."}

    if dry:
        return {"status": "accepted", "dry": True, "bus": bus.get("regNo"), "km": km,
                "prev": prev, "raw": raw,
                "reply": f"[dry] {bus.get('regNo')}: {km:,} km read, nothing written."}

    with _lock:
        c = db()
        # Re-read the bus under the lock and change only the odometer. The copy
        # read before the vision call can be a minute old, and writing it back
        # whole silently undid any owner or supervisor edit made meanwhile.
        row = c.execute("SELECT data FROM records WHERE store='buses' AND id=?", (bus["id"],)).fetchone()
        try:
            cur = json.loads(row[0]) if row else None
        except Exception:
            cur = None
        changed = (not isinstance(cur, dict) or cur.get("_deleted") or cur.get("odoBroken")
                   or int(cur.get("odometer") or 0) > km)
        if changed:
            log["status"] = "held-changed"
            rev = _base_rev(c)
            _upsert_record(c, "odometerlogs", log["id"], log, now, rev)
            c.commit(); c.close()
            return {"status": "held", "bus": bus.get("regNo"), "km": km, "reply":
                    f"{bus.get('regNo')}: bus ki details abhi badli hain. Office check karega."}
        cur["odometer"] = km
        cur["odometerAt"] = now
        cur["updatedAt"] = max(now, int(cur.get("updatedAt") or 0) + 1)
        rev = _base_rev(c)
        rev = _upsert_record(c, "buses", cur["id"], cur, cur["updatedAt"], rev)
        _upsert_record(c, "odometerlogs", log["id"], log, now, rev)
        c.commit(); c.close()

    delta = f" (+{km - prev:,} km)" if prev else ""
    return {"status": "accepted", "bus": bus.get("regNo"), "km": km, "prev": prev,
            "reply": f"{bus.get('regNo')}: {km:,} km darj ho gaya{delta}. Dhanyavaad."}


def _write_odo_log(log):
    with _lock:
        c = db()
        rev = _base_rev(c)
        _upsert_record(c, "odometerlogs", log["id"], log, log["at"], rev)
        c.commit(); c.close()


def store_challan_snapshot(payload):
    """Write one bus's snapshot into the synced record set, keyed by registration.

    Goes through the same records table every other store uses, so it rides the
    normal /pull to every device with no extra plumbing. Failure here must not
    fail the caller's lookup — they already paid the credit and should still get
    their answer.
    """
    try:
        with _lock:
            c = db()
            rev = _base_rev(c)
            _upsert_record(c, "challans", payload["rc"], payload, payload["updatedAt"], rev)
            c.commit(); c.close()
    except Exception:
        pass


def echallan_lookup(rc_no):
    """One upstream challan lookup. Returns (payload, error_tuple_or_None).

    Asks for the OFFICIAL form of the plate — district to two digits, number to
    four — because that is how the registry holds it. The fleet list dropped the
    zero on 15 buses, and a lookup for MP44ZD471 against a registry that knows
    MP44ZD0471 does not fail: it comes back empty, which the app shows as a green
    "no pending challans". A miss that looks like a clean bill is the one outcome
    this feature exists to prevent.

    The snapshot is stored under that same padded key. Snapshots written before
    this change sit under the old spelling; the app reconciles the two and does
    not trust an old one that found nothing (see challanSnapshots() in app.js)."""
    rc = norm_reg(re.sub(r"[^A-Za-z0-9]", "", (rc_no or "")))
    if not rc:
        return None, (400, {"error": "rc_no required"})
    url = f"{ECHALLAN_BASE}/vahanfin/echallan?rc_no={urllib.parse.quote(rc)}"
    # The edge in front of this API 403s the default "Python-urllib/3.x" agent.
    # Any ordinary UA passes; without one every lookup fails as Forbidden.
    req = urllib.request.Request(url, headers={
        "X-API-Key": ECHALLAN_API_KEY,
        "User-Agent": "GarageSaathi/1.0 (+https://github.com/Bhuwangarg/garage-saathi)",
        "Accept": "application/json",
    })
    try:
        with urllib.request.urlopen(req, timeout=45) as resp:
            j = json.loads(resp.read())
    except urllib.error.HTTPError as e:
        # 402 is out of credits — worth its own message, it is not a bug.
        if e.code == 402:
            return None, (402, {"error": "eChallan credits exhausted", "rc": rc})
        if e.code in (401, 403):
            return None, (502, {"error": "eChallan rejected the API key", "rc": rc})
        return None, (502, {"error": f"eChallan upstream error {e.code}", "rc": rc})
    except Exception:
        return None, (502, {"error": "eChallan unreachable", "rc": rc})

    rows = [_norm_challan(c) for c in (j.get("challans") or [])]
    pending = [r for r in rows if r["status"] == "Pending"]
    billing = j.get("_billing") or {}
    return {
        "rc": rc,
        # `updatedAt` is what the client's last-write-wins comparison reads. Without
        # it every pulled refresh would compare 0 > 0 and be silently discarded, so
        # a device would keep its first snapshot forever.
        "updatedAt": now_ms(),
        "fetchedAt": now_ms(),
        # A repeat lookup inside their cache window bills 0, and a provider outage
        # bills 0 too — so cost is per-fetch, not per-call. Surfaced so the app can
        # show what a fleet sweep actually spent.
        "creditsUsed": billing.get("cost"),
        "creditsLeft": billing.get("remaining_credits"),
        "providerUnavailable": bool(j.get("provider_unavailable")),
        "total": j.get("total_count", len(rows)),
        "pendingCount": j.get("pending_count", len(pending)),
        "disposedCount": j.get("disposed_count", len(rows) - len(pending)),
        "pendingFine": round(sum(r["fine"] for r in pending), 2),
        "pendingPayable": round(sum(r["payable"] for r in pending), 2),
        "courtCount": sum(1 for r in rows if r["sentToCourt"]),
        "challans": rows,
    }, None


# ONE CREDIT ANSWERS FOR A DAY (docs/v2/plan/saathi-next-follow-up-ui.md section 4): a result younger than this is the answer,
# unless the owner was shown that very one and asks again.
CHALLAN_KEEP_MS = 24 * 3600000
# One question about a bus at a time, on every server: the next press waits here and has what the first one paid for. A
# lock older than this was left by a server that died in the middle: the service has 45 seconds to be reached and as many
# to answer.
CHALLAN_LOCK_TTL_MS = 90000
CHALLAN_WAIT_SEC = 1.0


def _challan_lock(rc):
    """The value of this request's lock on a bus's check, or None while another request has it. It starts with the time it
    was taken, in digits enough that an older one is the smaller text: one statement takes a free lock or one left behind."""
    k, mine = "challancheck:" + rc, "%015d %s" % (now_ms(), uuid.uuid4().hex)
    with _lock:
        c = db()
        try:
            c.execute("INSERT INTO sys(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v WHERE sys.v<?",
                      (k, mine, "%015d" % (now_ms() - CHALLAN_LOCK_TTL_MS)))
            c.commit()
            row = c.execute("SELECT v FROM sys WHERE k=?", (k,)).fetchone()     # none: the other one ended just now
            return mine if row and row[0] == mine else None
        finally:
            c.close()


def _challan_unlock(rc, mine):
    """Never at the cost of the answer, which is paid for: a lock that stays is taken over when its time is up."""
    try:
        with _lock:
            c = db()
            c.execute("DELETE FROM sys WHERE k=? AND v=?", ("challancheck:" + rc, mine))
            c.commit()
            c.close()
    except Exception as e:
        print("challans: the lock on a check stays: %s" % type(e).__name__)


def challan_check(rc_no, again=""):
    """(status, body) for the owner's GET /challans. `again` is the `fetchedAt` of the result they were shown, as text.

    The stored result is looked at once nobody else is asking about this bus, so a press that waited, and one whose first
    answer was lost, name an older result than the one that is here by then: that one is theirs, marked `held`, and no
    credit is spent. An outage is passed on and never stored, or it would stand where the last result was."""
    rc = norm_reg(re.sub(r"[^A-Za-z0-9]", "", rc_no or ""))
    if not rc:
        return 400, {"error": "rc_no required"}
    mine = _challan_lock(rc)
    while not mine:
        time.sleep(CHALLAN_WAIT_SEC)
        mine = _challan_lock(rc)
    try:
        with _lock:
            c = db()
            had = _store_row(c, "challans", rc) or {}
            c.close()
        at = had.get("fetchedAt")
        if (_whole(at) and now_ms() - at < CHALLAN_KEEP_MS and not had.get("providerUnavailable") and again != str(at)):
            return 200, dict(had, held=True)
        payload, err = echallan_lookup(rc)
        if err:
            return err
        if not payload["providerUnavailable"]:
            # Persist so the whole fleet's snapshot is fetched once, not once per
            # device. Challan liability is something the supervisor needs to see
            # without anybody paying for it again.
            store_challan_snapshot(payload)
        return 200, payload
    finally:
        _challan_unlock(rc, mine)


# ------------------------------- HTTP --------------------------------------
# ------------------------------------------------------------------ bus timing
# docs/v2/plan/bus-timing-ux.md and -ui.md. Who may open it is the owner's question (UX doc, "Owner's questions"
# b); until he answers, owner and supervisor, the roles that already see GPS history.
BUS_TIMING_ROLES = ("owner", "supervisor")
_BUS_DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_BUS_TWO_DAYS = datetime.fromtimestamp(2 * 86400) - datetime.fromtimestamp(0)


def _bus_date(v):
    v = str(v or "").strip()
    if not _BUS_DATE.match(v):
        return None
    try:
        datetime.strptime(v, "%Y-%m-%d")
    except ValueError:
        return None
    return v


def bus_read(path, query):
    """(status, body) for GET /bus/now, /bus/day, /bus/fix. Reads only; the scheduler computes."""
    now = now_ms()
    with _lock:
        c = db()
        try:
            if path == "/bus/now":
                return 200, bustime_jobs.now_board(c, now)
            if path == "/bus/day":
                raw = (query.get("date") or [""])[0]
                date = _bus_date(raw) if raw else bustime_store.ist_date(now)
                if not date:
                    return 400, {"ok": False, "error": "date must be YYYY-MM-DD"}
                return 200, bustime_jobs.day_report(c, date, now)
            return 200, bustime_jobs.fix_report(c, bustime_store.ist_date(now), now,
                                                rbservices=_store_rows(c, "rbservices"))
        finally:
            c.close()


def bus_tick():
    """The scheduler's run. The daily mail is built under the lock and SENT after it is released: an SMTP
    connect, STARTTLS, login and send can take up to 30 s each, and /pull and /gps/ingest wait on _lock."""
    now = now_ms()
    with _lock:
        c = db()
        try:
            # A trip is looked up in redBus's list by its service and its date ("as-501-2026-12-23", bustime_assign), and
            # only the trips of these dates are measured.
            dates = ["%-" + d for d in bustime_jobs.trip_dates(now)]
            rows = {"gatechecks": _store_rows(c, "gatechecks", photos=False), "rbservices": _store_rows(c, "rbservices"),
                    "rbassign": _store_rows(c, "rbassign", " OR ".join(["id LIKE ?"] * len(dates)), dates)}
            out = bustime_jobs.tick(c, now, rows, defer_mail=True)
        except Exception as e:
            print("bus-timing tick failed: %s" % type(e).__name__, flush=True)
            return 502, {"ok": False, "error": "bus timing tick failed: %s" % type(e).__name__}
        finally:
            c.close()
    mail = out.pop("mail", None)
    if mail:
        date, subject, body = mail
        try:
            bustime_jobs.Mailer().send(subject, body)
        except Exception as e:                       # the mail server refused: say so, try again next tick
            print("bus-timing mail failed: %s" % type(e).__name__, flush=True)
            out["mailNote"] = "not sent: the mail server answered %s; next try in 10 minutes" % type(e).__name__
            return 200, out
        with _lock:
            c = db()
            try:
                bustime_store.mark_report_sent(c, date, now)
            finally:
                c.close()
        out["mailed"] = date
    return 200, out


def _bus_db(fn):
    """fn(connection), with the connection handed back and _lock left before this returns (bus_track.run)."""
    with _lock:
        c = db()
        try:
            return fn(c)
        finally:
            c.close()


def _bus_track_timer(auth_header):
    """The host's timer. Vercel sends CRON_SECRET with every call of vercel.json's `crons` once it is set; the scheduler's
    token opens the door too, for a run started by hand."""
    secret = os.environ.get("CRON_SECRET", "").strip()
    return (len(secret) >= 16 and _secret_eq(auth_header, "Bearer " + secret)
            or len(AI_CRON_TOKEN) >= 24 and _secret_eq(auth_header, "Bearer " + AI_CRON_TOKEN))


def bus_track_run(auth_header):
    """GET /bus/track, every 2 minutes -> (status, body). Switched off it answers so and asks the database nothing."""
    cfg = bus_track.settings(os.environ)
    if cfg is None:
        return 200, {"ok": True, "on": False}
    if not _bus_track_timer(auth_header or ""):
        return 401, {"error": "unauthorized"}
    try:
        out = bus_track.run(_bus_db, cfg)
    except Exception as e:                           # what was stored is stored: the next run goes on from there
        print("bus-track run failed: %s" % type(e).__name__, flush=True)
        return 502, {"ok": False, "error": "bus track run failed: %s" % type(e).__name__}
    print("bus-track: %s" % json.dumps(out), flush=True)
    return 200, out


def _bus_track_health():
    if bus_track.settings(os.environ) is None:
        return {"on": False, "note": bus_track.note(os.environ)}
    timer = len(os.environ.get("CRON_SECRET", "").strip()) >= 16
    try:
        return dict(bus_track.health(_bus_db, now_ms()), timer=timer)
    except Exception as e:
        return {"on": True, "timer": timer, "error": type(e).__name__}


def bus_assign(body):
    b = body if isinstance(body, dict) else {}
    date, sid, reg = _bus_date(b.get("date")), str(b.get("serviceId") or ""), b.get("reg")
    if not date:
        return 400, {"ok": False, "error": "date must be YYYY-MM-DD"}
    oldest = (datetime.strptime(bustime_store.today_ist(), "%Y-%m-%d") - _BUS_TWO_DAYS).strftime("%Y-%m-%d")
    if date < oldest:
        # Of the past only today and the two days before are measured again (bustime_jobs.trip_dates), and positions are
        # kept 3 days: a change further back would show the new bus against the old bus's figures.
        return 400, {"ok": False, "error": "only the last 3 days can be changed: older positions are gone"}
    if reg is not None and not isinstance(reg, str):
        return 400, {"ok": False, "error": "reg must be a registration or null"}
    key = norm_reg(reg) if reg else ""
    if reg and (not key or len(key) > 20 or not re.match(r"^[A-Z0-9]+$", key)):
        return 400, {"ok": False, "error": "that is not a registration"}
    with _lock:
        c = db()
        try:
            if sid not in {s["service_id"] for s in bustime_store.services(c)}:
                return 400, {"ok": False, "error": "no such service in the timetable"}
            bustime_store.set_assignment(c, date, sid, key, "office")
        finally:
            c.close()
    return 200, {"ok": True, "reg": key or None, "regText": bustime_jobs.reg_text(key) if key else None,
                 "source": "office"}


def bus_map(body):
    b = body if isinstance(body, dict) else {}
    rb, its, ok = str(b.get("rbId") or ""), str(b.get("itsId") or ""), b.get("confirm")
    if not rb or len(rb) > 30 or _UNSAFE_ID.search(rb) or not isinstance(ok, bool):
        return 400, {"ok": False, "error": "expected {rbId, itsId, confirm: true|false}"}
    with _lock:
        c = db()
        try:
            if its not in {s["service_id"] for s in bustime_store.services(c)}:
                return 400, {"ok": False, "error": "no such service in the timetable"}
            if ok:
                bustime_store.set_service_map(c, rb, its, confirmed=True)
            else:
                bustime_store.reject_service_map(c, rb, its)
        finally:
            c.close()
    return 200, {"ok": True}


def _release_db():
    """The request on this thread is over: a Postgres connection it still has goes back for
    the next request (see _PgConn.release). SQLite opens a connection per db()."""
    if _PG_CONN is not None:
        _PG_CONN.release()


def _log_crash(handler, e):
    """One line for a request whose handler raised: the route, the kind of error and
    the deepest line of this server it went through. Not the error's own text: it
    can quote the request (a PIN, a token, a phone number), and those never go in
    a log."""
    where, tb = "?", e.__traceback__
    while tb is not None:
        code = tb.tb_frame.f_code
        if os.path.dirname(os.path.abspath(code.co_filename)) == APP_ROOT:
            where = "%s:%d %s" % (os.path.basename(code.co_filename), tb.tb_lineno, code.co_name)
        tb = tb.tb_next
    print("request failed: %s %s -> %s at %s"
          % (handler.command, urlparse(handler.path).path, type(e).__name__, where))


class _BadBody(Exception):
    """A request body that is not a JSON object (Handler._body), or a value in it of the wrong kind (_asked). Answered
    400 by _one_request."""


def _asked(body, key, kind=str):
    """What a request gives under `key`; the empty one of that kind where it gives none.

    Another kind is the caller's mistake, and is told so: a number raised on .strip() and a list that was none on the
    loop over it, and the answer was "server error" (25 Dec 2026)."""
    v = body.get(key)
    if not v:
        return kind()
    if not isinstance(v, kind):
        raise _BadBody("%s must be %s" % (key, {str: "text", list: "a list", dict: "an object"}[kind]))
    return v


def _no_constant(name):
    """json.loads calls this for NaN, Infinity and -Infinity, which it accepts and JSON does not."""
    raise _BadBody("the request body has %s in it, which is not a number JSON can carry" % name)


def _one_request(handle):
    """Wraps do_GET/do_POST. On Vercel those are the entry points (see _boot), so
    this is the one place every request passes through on both hosts.

    A handler that raised used to end its request with no answer at all: the
    socket just closed, so the phone saw a network error, kept the batch and sent
    it again, and on Postgres the half-done transaction stayed open for the next
    request to commit (server-bugs report, C3 and S3). Now it is rolled back
    first, and then the caller gets a 500 it can read."""
    def run(self):
        self._answered = False
        try:
            return handle(self)
        except _BadBody as e:
            # The caller's mistake, not the server's: told what was wrong, and not logged as a crash.
            _release_db()
            if not self._answered:
                try:
                    self._send(400, {"ok": False, "error": str(e)})
                except Exception:
                    pass
        except DatabaseBusy as e:
            # Nothing was done: what the phone sent it keeps, and sends again.
            _release_db()
            if not self._answered:
                try:
                    self._send(503, {"ok": False, "error": str(e)}, retry_after=5)
                except Exception:
                    pass
        except Exception as e:
            _release_db()
            _log_crash(self, e)
            if not self._answered:
                try:
                    self._send(500, {"ok": False, "error": "server error"})
                except Exception:
                    pass                # the caller has gone; there is nobody left to tell
        finally:
            _release_db()
    run.__name__ = handle.__name__
    return run


# What somebody who is not signed in sees at a picture's address. It does not say whether there is one.
PHOTO_SIGN_IN = """<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Garage Saathi</title><style>body{font:17px/1.5 -apple-system,"Segoe UI",Roboto,"Noto Sans Devanagari",sans-serif;margin:0;padding:48px 24px;
text-align:center;color:#1c1c1e;background:#f2f2f7}h1{font-size:22px;line-height:1.35;margin:0 0 4px}p{margin:0 0 20px;color:#6c6c70}
a{display:inline-block;padding:12px 24px;border-radius:12px;background:#0071e3;color:#fff;text-decoration:none;font-weight:600}</style>
<h1>Sign in to see this picture</h1><p>Pictures from the garage open only for people who are signed in.</p>
<h1 lang="hi">यह फ़ोटो देखने के लिए साइन इन करें</h1><p lang="hi">गैराज की फ़ोटो सिर्फ़ साइन इन किए हुए लोगों को दिखती हैं।</p>
<a href="/">Open Garage Saathi</a></html>""".encode()


class Handler(BaseHTTPRequestHandler):
    # A connection that stops sending holds a thread; do not wait on it forever.
    timeout = 60

    def _send(self, code, payload=None, raw=None, ctype="application/json", cache=None,
              retry_after=None, cors=True, extra=None):
        """`cors=False` omits the CORS headers entirely, which is not the same as
        a restrictive origin: with no Access-Control-Allow-Origin at all, a page
        on another origin cannot READ the bytes from script. An <img> still
        renders, because displaying a cross-origin image has never needed CORS --
        only reading its pixels does, and nothing here does that.
        """
        if raw is not None:
            body = raw
        else:
            body = _json_text(payload).encode() if payload is not None else b""
        self.send_response(code)
        if cors:
            self.send_header("Access-Control-Allow-Origin", cors_origin_for(self.headers.get("Origin")))
            self.send_header("Vary", "Origin")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.send_header("Content-Type", ctype)
        if getattr(self, "_own_answer", False):
            cache = "no-store"          # round 2c: an answer for one person is never kept, by any cache
        if cache:
            self.send_header("Cache-Control", cache)
        if retry_after:
            self.send_header("Retry-After", str(int(retry_after)))
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if body:
            self.wfile.write(body)

    def send_response(self, code, message=None):
        # _one_request answers for a handler that raised, unless an answer had already begun.
        self._answered = True
        BaseHTTPRequestHandler.send_response(self, code, message)

    def _unversion(self, path):
        """Map /v1/x to /x. A version we do not speak is left to 404."""
        bare, want = _strip_version(path)
        if want is not None and want != PROTOCOL_VERSION:
            return path
        return bare

    def _rate_limited(self, me, bucket):
        """True when this request has been answered with a 429 and the caller
        must stop. Checked after auth, so the counter is per person."""
        ok, wait = _rate_ok((me or {}).get("id"), bucket)
        if ok:
            return False
        print("rate limit: %s hit the %s ceiling, told to wait %ds" % ((me or {}).get("id"), bucket, wait))
        self._send(429, {"error": "too many requests", "retryAfterSec": wait}, retry_after=wait)
        return True

    def _body(self, clean=True):
        """The request body, a JSON object. Anything else raises _BadBody, which is answered 400.

        Its text comes cleaned of what no database can keep (_scrub): a field cut at its longest can end in half an
        emoji, and a login's name or a claim's note with one in it was answered "server error". `clean=False` is for
        a push and an import, whose records are cleaned one by one so that the phone gets its own back; for what is about
        a login and for a phone's alerts, where such an id, key or address is refused instead of taken for another one's
        that is like what is left of it; and for a picture.

        A body that would not parse used to be read as {}, so a /push cut off on the way answered
        200 `applied: 0`, and a phone takes a 200 with nothing refused to mean the batch landed
        (server-bugs report, M5). And every route reads the body as an object, so JSON that is not
        one raised out of the handler. NaN and Infinity are refused too: json.loads accepts them, and
        once stored they went back out as text no browser can parse (C2)."""
        n = self._content_length() or 0
        try:
            body = json.loads(self.rfile.read(n) or b"{}", parse_constant=_no_constant)
        except _BadBody:
            raise
        except Exception:
            raise _BadBody("the request body is not JSON") from None
        if not isinstance(body, dict):
            raise _BadBody("the request body must be a JSON object")
        if clean:
            _scrub(body)
        return body

    def _content_length(self):
        """The declared body size, or None if it is unusable.

        The header was trusted as given: a negative value read until the client
        hung up (and slipped under the upload cap, since -1 is not greater than
        it), and a huge one was buffered in full before any login was checked."""
        try:
            n = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            return None
        return n if 0 <= n <= MAX_REQUEST_BYTES else None

    def _raw_body(self):
        """Undecoded bytes — Meta's webhook signature is computed over the exact
        payload, so it cannot be re-serialised from parsed JSON."""
        n = self._content_length() or 0
        try:
            return self.rfile.read(n) or b""
        except Exception:
            return b""

    def _bearer(self):
        h = self.headers.get("Authorization") or ""
        return h[7:] if h.startswith("Bearer ") else ""

    def _auth_user(self):
        return user_for_token(self._bearer())

    def do_OPTIONS(self):
        self._send(204)

    def parse_request(self):
        """Restore the client's original path.

        Vercel rewrites do not pass the requested URL through to the function —
        the handler receives the rewrite DESTINATION. Measured on the live
        deployment: a request for /health arrived as /api/index, and /auth/login
        as /api/index?path=login, so every route except / returned 404 while
        looking perfectly correct from outside.

        vercel.json therefore rewrites to /api/index?__p=<original path>, and this
        puts it back before any routing happens. Any other query parameters the
        client sent are preserved. A direct request (local, Render, Docker) has no
        __p and is left untouched.
        """
        ok = BaseHTTPRequestHandler.parse_request(self)
        if not ok:
            return ok
        try:
            u = urlparse(self.path)
            q = parse_qs(u.query, keep_blank_values=True)
            orig = (q.pop("__p", [""]) or [""])[0]
            if orig.startswith("/"):
                rest = urlencode([(k, v) for k, vs in q.items() for v in vs])
                self.path = orig + ("?" + rest if rest else "")
        except Exception:
            pass                       # never let path rewriting break a request
        # Round 2c: the new app's own answers under /v2/data/ are answered as their plain
        # paths, and never kept by a cache (OWN_ANSWER_ROUTES, _send).
        try:
            mapped = _own_answer_path(self.path)
            self._own_answer = mapped is not None
            if mapped is not None:
                self.path = mapped
        except Exception:
            self._own_answer = False
        return ok

    def handle_one_request(self):
        # Kept for the long-running server (Render, Docker, local), where this is
        # the choke point. Vercel bypasses it, which is why do_GET/do_POST call
        # _boot() as well; bootstrap() itself is idempotent.
        self._boot()
        return BaseHTTPRequestHandler.handle_one_request(self)

    @_one_request
    def do_GET(self):
        path = urlparse(self.path).path
        if path.startswith(("/photos/", "/uploads/")):
            return self._photo(path.split("/", 2)[2])       # before _boot(): it needs no database
        if path == "/bus/track":                            # the host's timer; before _boot() too: switched off it asks nothing
            return self._send(*bus_track_run(self.headers.get("Authorization")), cache="no-store")
        self._boot()
        u = urlparse(self.path)._replace(path=self._unversion(urlparse(self.path).path))
        if "%00" in u.query or "\x00" in u.query:           # in no text a database keeps, and Postgres raises when asked for it
            return self._send(400, {"error": "the address has a character in it that is no text"})
        # "/" is the app when the PWA is bundled with the function, and only falls
        # back to health when it is not (a backend-only deploy). /health is always
        # health, which is what the keepalive cron and every deploy check use.
        # Which app answers "/" is V2_AT_ROOT's decision and nothing else's.
        # Both branches are spelled out rather than folded into one expression:
        # the way back has to be as visible as the way forward, and
        # check-v2-isolation.sh reads both lines to prove neither was deleted.
        # Saathi Next (docs/v2/plan/saathi-next-*.md) is a third app, built at /next/ beside the other two. For the
        # day it replaces v2 at "/" it has its own switch, NEXT_AT_ROOT=1 in the environment, off unless set. It sits
        # ABOVE the two V2_AT_ROOT lines and leaves them as they are: they are read by check-v2-isolation.sh, and
        # with the switch off this branch is never taken, so "/" is exactly what it was.
        if u.path == "/" and _next_at_root() and self._serve_static("/next/index.html"):
            return
        if u.path in ("/next", "/next/") and self._serve_static("/next/index.html"):
            return
        if u.path == "/":
            if not V2_AT_ROOT and self._serve_static("/index.html"):
                return
            if V2_AT_ROOT and self._serve_static("/v2/index.html"):
                return
        # v2 is served from the v2/ directory as plain files: /v2/app.js and the
        # rest already resolve through _serve_static, which allows the directory
        # and the extensions. Only the bare path needs saying, because
        # _serve_static refuses anything without an extension in _STATIC_OK.
        #
        # The eventual cutover is this handler serving /v2/index.html for "/"
        # instead of /index.html -- one line, and therefore one line to undo,
        # which is the whole reason v2 is a directory rather than a branch.
        if u.path in ("/v2", "/v2/") and self._serve_static("/v2/index.html"):
            return
        # Every browser asks for /favicon.ico on its own, and there is no such file,
        # so each page load of the new app logged a 404 (round 2's small list). The
        # app's own icon answers it; nothing else is served under that name.
        if u.path == "/favicon.ico" and self._serve_static("/icons/icon-192.png"):
            return
        if u.path in ("/", "/health"):
            _hazri_close_now()                             # the cron's call: it is what stores a night by 06:02
            _gps_hydrate()                                 # accurate live count on serverless (fresh container)
            _turso_live = bool(_USE_TURSO and _TURSO_OK)   # actually connected, not just configured
            # `persistent` must mean "survives a redeploy", which disk-backed SQLite
            # does. Reporting it as False there sent us chasing a data-loss scare
            # that was really just a naming bug.
            # Postgres is durable by definition — if we can answer at all, the
            # connection came up, because _connect() refuses to start without it.
            _db_ok, _db_err = db_probe()
            _persistent = (_USE_PG and _db_ok) or _turso_live or (not _USE_TURSO and _DISK_PERSISTENT)
            _mode = ("postgres" if (_USE_PG and _db_ok) else
                     "postgres-unreachable" if _USE_PG else
                     "turso" if _turso_live else
                     ("sqlite-disk" if _persistent else "sqlite-ephemeral"))
            # diskVerified is the only trustworthy signal: true means data written
            # before a previous restart was still on disk at this boot.
            _verified = None if _turso_live else (_DISK_BOOTS > 1)
            return self._send(200, {"ok": True, "service": "garage-saathi-sync", "db": "turso" if _turso_live else "sqlite",
                                     "dbMode": _mode, "dbPath": None if _turso_live else DB,
                                     "dbOk": _db_ok, "dbError": _db_err,
                                     "bootstrapped": _BOOTSTRAPPED, "bootstrapError": _BOOT_ERROR,
                                     # Whether a restore is possible at all. The 403 from
                                     # /admin/import cannot tell "your token is wrong" from
                                     # "the server has none", and the value is write-only in
                                     # the dashboard, so neither side could check. Presence
                                     # only — never the value.
                                     "importTokenSet": bool(os.environ.get("IMPORT_TOKEN", "").strip()),
                                     # Identifies the DEPLOYMENT, not the source. BUILD_TAG only
                                     # moves when code changes, so it cannot tell a redeploy from
                                     # no redeploy — and env values only refresh on a rebuild, so
                                     # that is exactly the question that keeps coming up.
                                     "deployId": os.environ.get("VERCEL_DEPLOYMENT_ID")
                                                 or os.environ.get("VERCEL_URL"),
                                     "commit": (os.environ.get("VERCEL_GIT_COMMIT_SHA") or "")[:7] or None,
                                     "diskVerified": None if _USE_PG else _verified,
                                     "diskBoots": _DISK_BOOTS, "diskError": _DISK_ERROR,
                                     # Host only — never the password, /health is public.
                                     "pgHost": _pg_host(),
                                     "persistent": _persistent, "tursoConfigured": _USE_TURSO, "tursoConnected": _TURSO_OK,
                                     "urlSet": bool(TURSO_URL), "tokenSet": bool(TURSO_TOKEN),
                                     "aiKeySet": bool(ANTHROPIC_API_KEY), "vapidReady": _WEBPUSH and bool(_vapid_pem_path()),
                                     # Two separate facts, because they fail separately and the
                                     # symptom is identical from outside: `build` is the commit
                                     # actually running (auto-deploy is off, so a restart can pick
                                     # up a new env var while still serving old code), and
                                     # echallanKeySet is whether the key reached the process.
                                     "build": BUILD_TAG, "echallanKeySet": bool(ECHALLAN_API_KEY),
                                     "schemaVersion": SCHEMA_VERSION, "protocol": PROTOCOL_VERSION,
                                     "flags": feature_flags(),
                                     "rateLimit": {"syncPerMin": RL_SYNC_PER_MIN,
                                                   "uploadPerHour": RL_UPLOAD_PER_HOUR,
                                                   "off": RATE_LIMIT_OFF},
                                     # Which key the odometer OCR will actually use. Names the
                                     # provider and model but never the key, so a misconfigured
                                     # switch is visible without dashboard access.
                                     "vision": {"provider": vision_config()[0] or None,
                                                "model": vision_config()[2] or None},
                                     "photos": "r2" if _USE_R2 else "disk", "photosPersistent": _USE_R2,
                                     # Per-var presence (booleans only, no secrets) so a missing/misnamed
                                     # R2 env var can be pinpointed without dashboard access.
                                     "r2Vars": {"R2_ACCOUNT_ID": bool(R2_ACCOUNT_ID), "R2_ACCESS_KEY_ID": bool(R2_ACCESS_KEY),
                                                "R2_SECRET_ACCESS_KEY": bool(R2_SECRET_KEY), "R2_BUCKET": bool(R2_BUCKET),
                                                "R2_PUBLIC_URL": bool(R2_PUBLIC_URL)},
                                     # Whether the bucket answers, not just whether it is configured.
                                     "r2": r2_probe(),
                                     "gpsIngest": _GPS_TOKEN_OK, "gpsLiveRegs": len(LIVE_GPS),
                                     # Always 200; the truth is in the body. A check that
                                     # reads only the status has already stayed green
                                     # through the outage it existed to catch.
                                     "permsOk": perms_ok(),
                                     # Whether every ended night is stored, read from the records themselves.
                                     "hazri": _hazri_health(),
                                     # Whether a claim can be mailed: a yes/no and the limit,
                                     # never the host, the user, an address or the password.
                                     "mailSet": claim_mail.mail_set(claim_mail.config()),
                                     "mailMaxMb": claim_mail.config()["maxMb"],
                                     # Whether the insurance reminders can go out: a yes/no,
                                     # never a number.
                                     "insuranceWaSet": insurance_wa_set(),
                                     # The buses' positions to Mahalaxmi OS: on or off, when it last answered, and
                                     # an alarm, which health.yml turns into a mail.
                                     "busTrack": _bus_track_health()})
        # The login screen is built from whoever this device knows about, and a
        # device that has never synced knows only the bundled roster. So a person
        # created on the office laptop had no tile on a new phone, and the tile is
        # what you need in order to sign in and sync. Unauthenticated on purpose:
        # seed-data.js already ships every staff name to anyone who opens the app,
        # so this exposes nothing new — and it carries no PIN, hash or salt.
        if u.path == "/roster":
            with _lock:
                c = db()
                rows = c.execute("SELECT id,name,role FROM users ORDER BY role,name").fetchall()
                c.close()
            return self._send(200, {"users": [{"id": r[0], "name": r[1], "role": r[2]} for r in rows]})
        if u.path == "/hazri/month":
            me = self._auth_user()
            if not me:
                return self._send(401, {"error": "unauthorized"})
            if not v2_perms.may_hazri(me.get("role")):
                return self._send(403, {"error": "forbidden"})
            if self._rate_limited(me, "sync"):
                return None
            _hazri_close_now()
            code, out = hazri_month_read((parse_qs(u.query).get("ym") or [""])[0])
            return self._send(code, out, cache="no-store")
        if u.path == "/changelog":                   # who changed what: the owner's alone (saathi-next-changelog-ui.md)
            me = self._auth_user()
            if not me:
                return self._send(401, {"error": "unauthorized"})
            if me.get("role") != "owner":
                return self._send(403, {"error": "forbidden"})
            if self._rate_limited(me, "sync"):
                return None
            q = parse_qs(u.query)
            one = lambda k: (q.get(k) or [""])[0] or None
            try:
                before = int(one("before")) if one("before") else None
                limit = int(one("limit")) if one("limit") else 200
                if before is not None and abs(before) > _BIGINT_MAX:
                    raise ValueError
            except ValueError:
                return self._send(400, {"error": "before and limit are numbers"})
            return self._send(200, read_changelog(one("store"), one("id"), one("by"), before, limit, one("last"),
                                                  one("not")), cache="no-store")
        if u.path == "/my/coaching":                 # a driver/conductor's own approved weekly notes
            me = self._auth_user()
            if not me:
                return self._send(401, {"error": "unauthorized"})
            if self._rate_limited(me, "sync"):
                return None
            return self._send(200, my_coaching(me["id"]), cache="no-store")
        if u.path == "/my/reviews":                  # a driver/conductor's own redBus reviews
            me = self._auth_user()
            if not me:
                return self._send(401, {"error": "unauthorized"})
            if self._rate_limited(me, "sync"):
                return None
            return self._send(200, crew_reviews_for(me["id"]), cache="no-store")
        if u.path == "/crew/reviews":                # round 6b: every review traced, for the logins with crewPerf
            me = self._auth_user()
            if not me:
                return self._send(401, {"error": "unauthorized"})
            if self._rate_limited(me, "sync"):
                return None
            status, body = crew_perf_answer(me)
            return self._send(status, body, cache="no-store")
        if u.path == "/insurance/active":            # which buses are in service, for whoever keeps the policies
            me = self._auth_user()
            if me and self._rate_limited(me, "sync"):
                return None
            status, body = insurance_active(me)
            return self._send(status, body, cache="no-store")
        if u.path == "/pull":
            me = self._auth_user()
            if not me:
                # A login deleted or given a new PIN loses its pictures here too, not a day later: the pass, and what
                # that phone's browser kept. One that has only run its hours keeps them: the same person comes back.
                extra = self._no_picture_pass() or {}
                if session_end(self._bearer()) == "login":
                    extra["Clear-Site-Data"] = '"cache"'
                return self._send(401, {"error": "unauthorized"}, extra=extra)
            if self._rate_limited(me, "sync"):
                return None
            q = parse_qs(u.query)
            since = (q.get("since") or ["0"])[0]
            # A cursor is a rev: a whole number, 0 or more, that the rev column can hold. "abc", "1.5"
            # or a cursor a device stored as NaN used to raise and close the socket with no answer.
            if not (since.isascii() and since.isdigit()) or int(since) > _BIGINT_MAX:
                return self._send(400, {"error": "since must be a whole number, 0 or more"})
            since = int(since)

            def _stores(param):
                """A comma-separated store list from the query, cleaned.

                Neither of these can widen what a login receives. `defer` only
                removes stores from the page, and `only` is intersected with what
                redact_for would have allowed anyway -- so the worst a crafted
                request can do to itself is ask for less."""
                raw = (q.get(param) or [""])[0]
                names = [x.strip() for x in raw.split(",") if x.strip()]
                # Shape, not a list: there is no single server-side register of
                # store names to check against, and inventing a second copy of one
                # is how the skip list and redact_for would drift apart. A name
                # that is not a real store simply matches no rows -- the SQL is
                # parameterised either way -- so the cost of a typo is our own GPS
                # data not arriving, which is visible, rather than anything leaking.
                return [x for x in names if _STORE_NAME.match(x)][:40]

            out = pull(since, actor=me, only=_stores("store") or None,
                       defer=_stores("defer") or None)
            # Carried on every pull rather than fetched separately: a flag the
            # client learns about a tick late is fine, one it has to make an
            # extra request for will not be read at all.
            out["flags"] = feature_flags()
            out["protocol"] = PROTOCOL_VERSION
            # A session in use, close to its end, gets a fresh one (audit A2).
            # The client keeps it only when it is for the person already signed in.
            # Only for a pull that ASKS (`renew=1`, the new app's): the old app
            # never reads one, so in the last 2 h of each of its sessions every
            # poll ran the account lookup below and threw the answer away (the
            # stage-1 hand-over's residual, round 2).
            if (q.get("renew") or [""])[0] == "1":
                _h = self.headers.get("Authorization") or ""
                fresh = renewed_token(_h[7:] if _h.startswith("Bearer ") else "")
                if fresh:
                    out["token"] = fresh
            return self._send(200, out, cache="no-store", extra=self._picture_pass(me["id"]))
        if u.path == "/gps":
            # Live position, speed and ignition of a named bus. Registration
            # numbers are painted on the buses, so this must not be anonymous.
            if not self._auth_user():
                return self._send(401, {"error": "unauthorized"})
            q = parse_qs(u.query)
            bus_id = (q.get("busId") or [""])[0]
            if not bus_id:
                return self._send(400, {"error": "busId required"})
            odo = _number((q.get("odo") or ["0"])[0]) or 0      # only the simulator reads it: no reason to keep the position back
            reg = (q.get("reg") or [""])[0]
            _gps_hydrate()
            return self._send(200, gps_telemetry(bus_id, odo, reg))
        if u.path == "/push/vapid":                   # public VAPID key for the browser to subscribe
            return self._send(200, {"publicKey": VAPID_PUBLIC, "enabled": _WEBPUSH and bool(_vapid_pem_path()),
                                    "webpush": _WEBPUSH,
                                    "keyEnv": bool(os.environ.get("VAPID_PRIVATE_KEY")),   # is the env var visible to the process?
                                    "secretFile": os.path.exists("/etc/secrets/vapid_private.pem")})
        if u.path == "/gps/latest":                  # provider self-check
            # The provider checks a push landed with its own ingest token; the
            # app uses a session. Anyone else gets nothing.
            prov = _GPS_TOKEN_OK and _secret_eq(
                self.headers.get("Authorization", ""), "Bearer " + GPS_INGEST_TOKEN)
            agent, denied = agent_with_scope(self.headers.get("Authorization", ""), "gps")
            if not prov and not agent and not self._auth_user():
                return self._send(401, {"error": "unauthorized"})
            if agent:
                print("[gps] agent:%s %s" % (agent, u.path), flush=True)
            if denied == 403:                          # AGENT_SCOPES withdrew gps from this agent
                return self._send(403, {"error": "forbidden"})
            reg = (parse_qs(u.query).get("reg") or [""])[0]
            _gps_hydrate()
            data = LIVE_GPS.get(norm_reg(reg))
            return self._send(200 if data else 404, data or {"error": "no telemetry for reg"})
        if u.path in ("/bus/now", "/bus/day", "/bus/fix"):     # bus timing (owner, supervisor)
            me = self._auth_user()
            if not me:
                return self._send(401, {"error": "unauthorized"})
            if me["role"] not in BUS_TIMING_ROLES:
                return self._send(403, {"error": "forbidden"})
            if self._rate_limited(me, "sync"):
                return None
            return self._send(*bus_read(u.path, parse_qs(u.query)))

        if u.path == "/gps/fleet":                    # every registration AirFi has pushed
            agent, denied = agent_with_scope(self.headers.get("Authorization", ""), "gps")
            if not agent and not self._auth_user():
                return self._send(401, {"error": "unauthorized"})
            if agent:
                print("[gps] agent:%s %s" % (agent, u.path), flush=True)
            if denied == 403:                          # AGENT_SCOPES withdrew gps from this agent
                return self._send(403, {"error": "forbidden"})
            _gps_hydrate()
            buses = [{"reg": v.get("reg") or k, "odometer": v.get("odometer"), "lastPing": v.get("lastPing"),
                      "lat": v.get("lat"), "lng": v.get("lng"), "speedKph": v.get("speedKph"), "ignition": v.get("ignition")}
                     for k, v in LIVE_GPS.items()]
            return self._send(200, {"buses": sorted(buses, key=lambda b: b["reg"])})

        if u.path.startswith("/agent/"):             # read-only routes for agents, each behind its own scope
            # Only an agent's key opens these: a session or the provider token is not
            # an agent and gets 401. A path that is not a route has no scope, so no
            # agent is let in to it either.
            agent, denied = agent_with_scope(self.headers.get("Authorization", ""), AGENT_ROUTE_SCOPE.get(u.path))
            if agent:                                  # named whether it is let in or not
                print("[agent] agent:%s %s" % (agent, u.path), flush=True)
            if denied:
                return self._send(denied, {"error": "unauthorized" if denied == 401 else "forbidden"})
            # Past the scope check. Each route is answered here with an `if u.path ==`;
            # one that is listed in AGENT_ROUTE_SCOPE but has no branch here is a 404.
            # The request was logged above, so these handlers print nothing (and the plate
            # in a query string never reaches the log).
            if u.path == "/agent/crew":
                return self._send(200, agent_crew(), cache="no-store")
            if u.path == "/agent/coaching":
                try:
                    since = int((parse_qs(u.query).get("approvedSince") or ["0"])[0])
                except ValueError:
                    since = 0                          # not a whole number of milliseconds: from the beginning
                return self._send(200, agent_coaching(since), cache="no-store")
            if u.path == "/agent/bus-papers":
                code, body = agent_bus_papers((parse_qs(u.query).get("reg") or [""])[0])
                return self._send(code, body, cache="no-store")
            return self._send(404, {"error": "not found"})

        if u.path == "/wa/webhook":
            # Meta's one-time verification handshake: echo hub.challenge back in
            # plain text when the token matches. Anything else must not 200, or the
            # webhook registers against a token we never agreed.
            q = parse_qs(u.query)
            mode = (q.get("hub.mode") or [""])[0]
            token = (q.get("hub.verify_token") or [""])[0]
            challenge = (q.get("hub.challenge") or [""])[0]
            # In constant time, as the tokens in headers are: `==` stops at the first character that
            # differs, so how long a refusal took told the sender how much of a guess was right.
            if mode == "subscribe" and WA_VERIFY_TOKEN and _secret_eq(token, WA_VERIFY_TOKEN):
                body = challenge.encode()
                self.send_response(200)
                self.send_header("Content-Type", "text/plain")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
                return
            return self._send(403, {"error": "verification failed"})

        if u.path == "/challans":     # eChallan proxy — keeps the API key OFF devices
            me = self._auth_user()
            if not me:
                return self._send(401, {"error": "unauthorized"})
            # Each lookup spends a paid credit, so it is the owner's to ask for. Who
            # may read the results is v2_perms' to say, as for any other store.
            if me["role"] != "owner":
                return self._send(403, {"error": "only the owner can check challans"})
            if not ECHALLAN_API_KEY:
                return self._send(501, {"error": "eChallan not configured on server"})
            q = parse_qs(u.query)
            return self._send(*challan_check((q.get("rc_no") or [""])[0], (q.get("again") or [""])[0]))

        # Echo the path the process actually received. Behind a platform that
        # rewrites URLs (Vercel routes everything to one function) the request the
        # handler sees is not always the one the client sent, and without this the
        # symptom is an unexplainable 404 on a route that demonstrably exists.
        if self._serve_static(u.path):
            return
        self._send(404, {"error": "not found", "sawPath": self.path,
                         "sawMethod": self.command})

    def _serve_static(self, path):
        """Serve a PWA file from the app root. Returns True if it handled it."""
        rel = path.lstrip("/") or "index.html"
        ext = os.path.splitext(rel)[1].lower()
        if ext not in _STATIC_OK:
            return False
        segs = [p for p in rel.split("/") if p]
        if not segs or segs[0] in _STATIC_DENY_DIRS or any(p.startswith(".") for p in segs) \
                or "backup" in segs[-1].lower():
            return False
        full = os.path.normpath(os.path.join(APP_ROOT, rel))
        # normpath collapses .., so this rejects traversal after resolution
        # rather than trying to spot it in the raw path.
        if not full.startswith(APP_ROOT + os.sep) or not os.path.isfile(full):
            return False
        try:
            with open(full, "rb") as f:
                body = f.read()
        except Exception:
            return False
        # Which build this page is (audit C1: "which app am I on?"). Written into
        # v2's document as it is served, so the commit travels WITH the page: the
        # worker caches it with everything else, and a device running yesterday's
        # cached copy says yesterday's build -- which is the thing to compare
        # with /health's `commit`. Not a header: a cached page has no headers.
        #
        # And into v2's WORKER (round 2b). The worker keeps every file of one
        # build in a cache named for that build, and a browser replaces a worker
        # only when the worker's own bytes change -- so they change with every
        # deploy, here. Every file of v2 also says which build it is
        # (X-GS-Build, below): the worker takes a file into its build only when
        # it says the same build, so a deploy landing half-way through its
        # download fails that install instead of mixing two builds.
        #
        # And into Saathi Next's document: a page of it that is left open for days
        # asks with it whether a newer build is out (next/session.js).
        build = _build_id() if segs[0] == "v2" else None
        if rel in ("v2/index.html", "v2/sw.js", "next/index.html"):
            body = body.replace(b"__GS_BUILD__", (build or _build_id()).encode("ascii", "replace"))
        # The day Saathi Next is the app at "/" (NEXT_AT_ROOT=1), a phone that ever opened v2 still has v2's worker
        # controlling "/", and that worker answers "/" from its own cache: the phone keeps drawing v2 however often
        # it is reloaded. The browser re-fetches this file to look for an update, so here it gets a worker that
        # retires v2's: it takes over, deletes v2's caches, unregisters itself and reloads its pages once, and the
        # next load of "/" comes from the network, which is Saathi Next. Off (the default), v2's worker is served
        # unchanged.
        if rel == "v2/sw.js" and _next_at_root():
            body = _RETIRE_V2_SW
        # The service worker must never be cached, or a device pins an old app.js
        # forever.
        #
        # Everything else is served stale-while-revalidate, which is a different
        # promise from "cache briefly". Under max-age=300 the edge dropped each
        # asset every five minutes, and the next person to ask for it waited on
        # THIS function to produce it again. Vercel reports a 1.6% cold start
        # rate, and measured from outside, roughly one request in twenty-five
        # takes 30-36 seconds instead of 0.24 -- so several times an hour
        # somebody's browser was waiting on a Python cold start to hand over a
        # 931KB app.js. That is paid by whoever happens to open the app at the
        # wrong moment, which is exactly the "sometimes it just hangs" nobody
        # could reproduce.
        #
        # With s-maxage + stale-while-revalidate the edge answers instantly from
        # what it already has and refreshes behind the request, so a cold start
        # costs the CDN a background fetch instead of costing a person their
        # morning. max-age=0 keeps the BROWSER asking, so the edge stays the one
        # place the freshness decision is made.
        #
        # Safe across a deploy because Vercel purges this cache on every
        # deployment: stale here means "a few minutes behind the edge", never "a
        # build behind". The worker is network-first on top of that.
        # The one header that lets a worker out of its directory, and the only
        # reason the cutover can work at all: a worker served from /v2/ cannot
        # control "/" without it, and a worker that cannot control "/" cannot
        # make "/" work offline. Narrow on purpose -- v2's worker only, and only
        # once v2 is the app. v1's own /sw.js never gets it, and neither does
        # any other file, so nothing else gains scope it was not reviewed for.
        extra = ({"Service-Worker-Allowed": "/"}
                 if V2_AT_ROOT and rel == "v2/sw.js" else None)
        # Saathi Next's worker may control "/" only on the day it is the app at "/" (NEXT_AT_ROOT=1). Off, it has no
        # such header and the browser caps it at /next/, as it caps v2's before the cutover.
        if _next_at_root() and rel == "next/sw.js":
            extra = {"Service-Worker-Allowed": "/"}
        # ...and whose "/" is, beside the build, on the day it is Saathi Next's: its worker asks for the build at each
        # open, and without this it had to fetch "/" as well, to see whose page came, and wait for that (next/sw.js).
        if build:
            extra = dict(extra or {}, **{"X-GS-Build": build})
            if _next_at_root():
                extra["X-GS-Root"] = "next"
        # Written out, and left alone. predeploy-gate.sh greps for this exact
        # line, and check-v2-isolation.sh counts the basename test and expects
        # ONE. Hoisting it into a variable broke the first; keeping a variable
        # beside it broke the second. Two checks spelling one rule differently,
        # which is the failure the gate's own comment predicted. Factor this and
        # you must change both checks in the same commit, and say why.
        self._send(200, raw=body, ctype=_CTYPES.get(ext, "application/octet-stream"),
                   extra=extra,
                   cache="no-cache" if os.path.basename(rel) == "sw.js"
                   else "public, max-age=0, s-maxage=600, stale-while-revalidate=86400")
        return True

    def _boot(self):
        """Vercel dispatches straight to do_GET/do_POST, so handle_one_request is
        not a reliable hook — bootstrap silently never ran there and every login
        returned 'invalid PIN' because no accounts had been seeded. Cheap after the
        first success: bootstrap() returns on a boolean."""
        try:
            bootstrap()
        except Exception as e:
            print("bootstrap failed: %s" % e)

    def _https(self):
        """Whether the caller came over https. Behind a TLS proxy the request arrives here as http and the proxy says
        so; any host that is not this machine is taken to be behind one."""
        host = self.headers.get("Host") or ""
        said = (self.headers.get("X-Forwarded-Proto") or "").split(",")[0].strip()
        return (said or ("http" if host.startswith(("localhost", "127.")) else "https")) == "https"

    def _picture_pass(self, uid):
        """The header that gives this phone its picture pass, or None when the one it has will do (photo_store.py)."""
        key = _photo_key()
        if photo_store.pass_fresh(key, photo_store.from_cookies(self.headers.get("Cookie")), uid):
            return None
        return {"Set-Cookie": photo_store.cookie(photo_store.make_pass(key, uid), self._https())}

    def _no_picture_pass(self):
        """The header that takes the pass away, or None when the phone has none."""
        if not photo_store.from_cookies(self.headers.get("Cookie")):
            return None
        return {"Set-Cookie": photo_store.cookie("", self._https(), 0)}

    def _photo(self, name):
        """GET /photos/<name>: a picture or a paper, for somebody signed in (saathi-next-photos-signed-in-ui.md 1).

        Licences and Aadhaar cards, faces, bills. They lay at a public address whose only lock was its 128-bit name, and an
        address gets out: a screenshot, a forwarded message, the phone of somebody who left. An <img> can carry no header,
        so the sign-in is shown by a cookie that opens this and nothing else. Kept by the browser it was sent to for
        thirty days, and by no other cache: a picture never changes under its name. `cors=False`: a page elsewhere cannot
        read the bytes. `nosniff`: an upload is never taken for a page."""
        if not _UPLOAD_NAME.match(name):
            return self._send(404, {"error": "not found"}, cors=False)
        if not photo_store.pass_uid(_photo_key(), photo_store.from_cookies(self.headers.get("Cookie"))) and not self._auth_user():
            if "text/html" in (self.headers.get("Accept") or ""):
                return self._send(401, raw=PHOTO_SIGN_IN, ctype="text/html; charset=utf-8", cache="no-store", cors=False)
            return self._send(401, {"error": "unauthorized"}, cache="no-store", cors=False)
        try:
            raw, ctype = read_photo(name)
        except photo_store.NotThere:                # for ten minutes: a page drawn again does not ask again for what was deleted
            return self._send(404, {"error": "not found"}, cache="private, max-age=600", cors=False)
        except photo_store.NoAnswer as e:
            print("photo store: %s" % e)
            return self._send(502, {"error": "the photo store did not answer"}, cache="no-store", cors=False)
        return self._send(200, raw=raw, ctype=ctype, cache="private, max-age=2592000, immutable", cors=False,
                          extra={"X-Content-Type-Options": "nosniff"})

    def _pictures_out(self):
        """POST /photos/out: what this browser kept of pictures goes, and the pass that opens them. Asked by a phone

          with no session                 somebody signed out;
          with the session it has         somebody had signed out with no signal, and somebody else has signed in since:
                                          the pass is theirs;
          with a session that has ended   the app was opened on it and only shows the sign-in page, so no pull tells it
                                          anything. When it has only run its hours nothing goes (session_end)."""
        token = self._bearer()
        me = None
        if token:
            self._boot()
            me = user_for_token(token)
            if not me and session_end(token) == "time":
                return self._send(200, {"ok": True, "kept": True}, cors=False)
        given = photo_store.cookie(photo_store.make_pass(_photo_key(), me["id"]), self._https()) if me else photo_store.cookie("", self._https(), 0)
        return self._send(200, {"ok": True}, cors=False, extra={"Set-Cookie": given, "Clear-Site-Data": '"cache"'})

    @_one_request
    def do_POST(self):
        if urlparse(self.path).path == "/photos/out":       # before _boot(): a sign-out needs no database
            return self._pictures_out()
        self._boot()
        u = urlparse(self.path)._replace(path=self._unversion(urlparse(self.path).path))
        if self._content_length() is None:
            self.close_connection = True
            return self._send(413, {"error": "request body missing a valid size, or too large"})
        if u.path == "/auth/login":
            b = self._body(clean=False)
            uid = b.get("userId")
            if uid is None:
                uid = ""
            # A login id is text the database can look up. A number raised on "u:" + uid, and a NUL
            # failed the lookup on Postgres; neither got an answer.
            if uid != "" and not _text_ok(uid):
                return self._send(400, {"error": "userId must be text"})
            ip = client_ip(self)
            attempt = uuid.uuid4().hex
            wait = reserve_attempt(uid, ip, attempt)
            if wait:
                return self._send(429, {"error": "too many attempts", "retryAfterSec": wait})
            refusal = login_refusal(uid, b.get("pin"))
            if refusal:
                # The right PIN for the account, but one printed in the public
                # source. Not a failed guess, so no lockout strike; `known` makes
                # the app drop any copy it cached instead of signing in offline.
                release_attempt(uid, ip, attempt)
                return self._send(403, {"error": refusal, "known": True})
            r = do_login(uid, b.get("pin"))
            if r and login_disabled(uid):
                # Right PIN, but the crew record says this person has left.
                # Said only after the PIN checks out, so it reveals nothing to
                # someone guessing.
                release_attempt(uid, ip, attempt)
                return self._send(403, {"error": "account_disabled", "known": True})
            if not r:
                # The attempt was already counted by reserve_attempt.
                # `known` lets the client treat this rejection as final instead of
                # falling back to a stale cached PIN. It leaks nothing: the login
                # screen already lists every account on the roster by name and id.
                return self._send(401, {"error": "invalid PIN", "known": user_exists(uid)})
            release_attempt(uid, ip, attempt)
            return self._send(200, r, extra=self._picture_pass(uid))

        if u.path == "/odometer/submit":
            # Transport-independent capture. Exists so the whole flow — routing,
            # OCR, validation, write — can be exercised and measured before the
            # WhatsApp Business account is approved, and so it stays testable
            # afterwards without sending real messages to crew.
            me = self._auth_user()
            if not me:
                return self._send(401, {"error": "unauthorized"})
            if me["role"] not in ("owner", "supervisor"):
                return self._send(403, {"error": "forbidden"})
            b = self._body()
            phone = _asked(b, "phone").strip()
            image = _asked(b, "image")
            if not phone or not image.startswith("data:"):
                return self._send(400, {"error": "phone and image (data URL) required"})
            return self._send(200, odometer_submit(phone, image, source="test",
                                                   dry=bool(b.get("dry"))))

        if u.path == "/wa/webhook":
            # WhatsApp Cloud API delivers inbound messages here. Meta retries on any
            # non-200, so this always answers 200 once the payload is understood —
            # a failed OCR is a conversation to have with the driver, not a delivery
            # failure to make Meta repeat.
            # Without the app secret nothing proves a delivery came from Meta, and
            # this used to process it anyway: anyone could post a fake message
            # and get odometer writes and replies from the business number. Refuse
            # instead. WA_ALLOW_UNSIGNED=1 is for local testing only.
            if not WA_APP_SECRET and not WA_ALLOW_UNSIGNED:
                print("wa/webhook refused: WA_APP_SECRET is not set")
                return self._send(503, {"error": "webhook disabled — set WA_APP_SECRET"})
            if WA_APP_SECRET:
                raw = self._raw_body()
                if not wa_client.verify_signature(raw, self.headers.get("X-Hub-Signature-256"), WA_APP_SECRET):
                    return self._send(403, {"error": "bad signature"})
                try:
                    b = json.loads(raw or b"{}")
                except Exception:
                    return self._send(200, {"ok": True})
            else:
                b = self._body()
            threading.Thread(target=_wa_handle, args=(b,), daemon=True).start()
            return self._send(200, {"ok": True})

        if u.path == "/hazri/close":         # close a month of the crew hazri (the owner)
            me = self._auth_user()
            if not me:
                return self._send(401, {"error": "unauthorized"})
            if not v2_perms.may_close_hazri(me.get("role")):
                return self._send(403, {"error": "forbidden"})
            if self._rate_limited(me, "sync"):
                return None
            code, out = hazri_close_month(self._body().get("month"), me)
            return self._send(code, out, cache="no-store")

        if u.path == "/auth/users":          # create staff (owner/supervisor only)
            me = self._auth_user()
            if not me:
                return self._send(401, {"error": "unauthorized"})
            if me["role"] not in ("owner", "supervisor"):
                return self._send(403, {"error": "forbidden"})
            b = self._body(clean=False)                     # its key says which request this is: refused below, not mended
            name, role, pin = _clean_text(_asked(b, "name")).strip(), b.get("role") or "mechanic", str(b.get("pin") or "")
            if not name or not pin:
                return self._send(400, {"error": "name and pin required"})
            if role not in ALL_ROLES:
                return self._send(400, {"error": "unknown role"})
            # The role in the body used to be taken as given, so a supervisor
            # could mint a login with role owner. The app's form refused that;
            # the server did not.
            if not may_manage(me["role"], role):
                return self._send(403, {"error": "only the owner can create that role"})
            if not (len(pin) == 4 and pin.isdigit()):
                return self._send(400, {"error": "pin must be 4 digits"})
            if pin_refusal("", role, pin):
                return self._send(400, {"error": "choose a different PIN"})
            # The key makes this request safe to send again (login_id_for). Without one, as the first app and v2's
            # screens send it, every request makes a login.
            key = b.get("key")
            if key is not None and not (_text_ok(key) and 16 <= len(key) <= 64):
                return self._send(400, {"error": "key must be 16 to 64 characters"})
            user = create_user(name, role, pin, login_id_for(me["id"], key, name, role) if key else None, me)
            if not user:
                return self._send(409, {"error": "this login was made and has been deleted since"})
            return self._send(200, {"user": user})

        if u.path == "/auth/users/rename":   # correct a name (owner/supervisor)
            me = self._auth_user()
            if not me:
                return self._send(401, {"error": "unauthorized"})
            if me["role"] not in ("owner", "supervisor"):
                return self._send(403, {"error": "forbidden"})
            b = self._body(clean=False)
            uid = _asked(b, "id").strip()
            # Collapse whitespace and cap the length: this string is rendered on
            # every login screen, and a name is not a place to smuggle layout in.
            name = " ".join(_clean_text(_asked(b, "name")).split())[:60]
            if not _text_ok(uid) or not name:
                return self._send(400, {"error": "id and name required"})
            with _lock:
                c = db()
                row = c.execute("SELECT role FROM users WHERE id=?", (uid,)).fetchone()
                c.close()
            if not row:
                return self._send(404, {"error": "no such account"})
            # A supervisor may tidy up the yard's names, but relabelling the
            # owner's account is the first move in making a fake one look real.
            if row[0] == "owner" and me["role"] != "owner":
                return self._send(403, {"error": "only the owner can rename an owner account"})
            out = rename_user(uid, name, me)
            if not out:
                return self._send(404, {"error": "no such account"})
            return self._send(200, {"ok": True, "user": out})

        if u.path == "/auth/users/delete":   # delete a login for good (owner only)
            me = self._auth_user()
            if not me:
                return self._send(401, {"error": "unauthorized"})
            # Owner only, and checked HERE rather than trusting the client: this
            # removes the credential itself, and a client check is a suggestion.
            if me["role"] != "owner":
                return self._send(403, {"error": "only the owner can delete a login"})
            uid = _asked(self._body(clean=False), "id").strip()
            if not _text_ok(uid):
                return self._send(400, {"error": "id required"})
            if uid == me["id"]:
                return self._send(400, {"error": "you cannot delete the account you are signed in with"})
            with _lock:
                c = db()
                row = c.execute("SELECT id,name,role FROM users WHERE id=?", (uid,)).fetchone()
                if not row:
                    c.close()
                    return self._send(404, {"error": "no such account"})
                if row[2] == "owner" and c.execute(
                        "SELECT COUNT(*) FROM users WHERE role='owner'").fetchone()[0] <= 1:
                    c.close()
                    return self._send(400, {"error": "that is the last owner — the garage would be locked out"})
                c.execute("DELETE FROM users WHERE id=?", (uid,))
                # Tombstone the synced roster row too, so every device drops the
                # name from its login screen instead of offering an account that
                # can no longer authenticate.
                rev = _base_rev(c)
                _upsert_record(c, "users", uid, {"id": uid, "_deleted": True}, now_ms(), rev)
                _log_login(c, me, uid, "delete", row[1], {"name": [row[1], None], "role": [row[2], None]})
                c.commit()
                c.close()
            # Historical records still carry this uid in `_by`; that provenance is
            # deliberately left alone, so the trail of who did what stays intact.
            return self._send(200, {"ok": True, "deleted": {"id": row[0], "name": row[1], "role": row[2]}})

        if u.path == "/auth/setpin":         # change own PIN, or owner/supervisor reset staff
            me = self._auth_user()
            if not me:
                return self._send(401, {"error": "unauthorized"})
            b = self._body(clean=False)
            target = b.get("userId") or me["id"]
            if not _text_ok(target):
                return self._send(400, {"error": "userId must be text"})
            pin = str(b.get("pin") or "")
            if not (len(pin) == 4 and pin.isdigit()):
                return self._send(400, {"error": "pin must be 4 digits"})
            trole = user_role(target)
            if not trole:
                return self._send(404, {"error": "no such user"})
            # Only self, or a manager changing the PIN of someone they manage.
            # The target's role used to go unread, so a supervisor could reset
            # the owner's PIN and then sign in as the owner.
            if target != me["id"] and not may_manage(me["role"], trole):
                return self._send(403, {"error": "forbidden"})
            own = target == me["id"]
            old = str(b.get("old") or "")
            if own and not old:
                return self._send(400, {"error": "type the PIN you use now as well"})
            if pin_refusal(target, trole, pin):
                return self._send(400, {"error": "choose a different PIN"})
            if own:
                # A phone left open on a table is not its owner: whoever changes their own PIN says the one they use
                # now, counted with the sign-in's own tries, or this would be a second door to guess at. A wrong one
                # is 403 and not 401, which the app takes for the end of the session.
                ip, attempt = client_ip(self), uuid.uuid4().hex
                wait = reserve_attempt(target, ip, attempt)
                if wait:
                    return self._send(429, {"error": "too many attempts", "retryAfterSec": wait})
                salt = None
                if pin_is(target, old):
                    release_attempt(target, ip, attempt)
                    salt = change_own_pin(target, old, pin, me)
                if not salt:
                    return self._send(403, {"error": "the PIN you use now is not right"})
                # The new salt ends every session the login had, this one too: the phone goes on with the new token.
                return self._send(200, {"ok": True, "token": _make_token(target, salt)})
            if not set_pin(target, pin, me):
                return self._send(404, {"error": "no such user"})
            return self._send(200, {"ok": True})

        if u.path == "/admin/backfill-contacts":   # one-time: bundle contacts → server (owner/supervisor)
            me = self._auth_user()
            if not me:
                return self._send(401, {"error": "unauthorized"})
            if me["role"] not in ("owner", "supervisor"):
                return self._send(403, {"error": "forbidden"})
            return self._send(200, backfill_contacts(_asked(self._body(), "records", list), me))

        if u.path == "/auth/register-roster":   # materialize crew server accounts (owner/supervisor)
            me = self._auth_user()
            if not me:
                return self._send(401, {"error": "unauthorized"})
            if me["role"] not in ("owner", "supervisor"):
                return self._send(403, {"error": "forbidden"})
            pins, gone = {}, []
            created = register_roster(_asked(self._body(), "crew", list), pins_out=pins, deleted_out=gone, actor=me)
            # The PINs go back to this manager's device and nowhere else; the
            # server keeps only their hashes. The response must not be cached.
            return self._send(200, {"ok": True, "created": created, "pins": pins, "deleted": gone,
                                    "reset": len(pins) - created}, cache="no-store")

        if u.path == "/push":
            me = self._auth_user()
            if not me:
                return self._send(401, {"error": "unauthorized"})
            if self._rate_limited(me, "sync"):
                return None
            _n = int(self.headers.get("Content-Length") or 0)
            if _n > MAX_PUSH_BYTES:
                return self._send(413, {"error": "push too large (max %d MB) — the device should "
                                                 "send fewer records per tick"
                                                 % (MAX_PUSH_BYTES // (1024 * 1024))})
            recs = self._body(clean=False).get("records")
            if recs is None:
                recs = []
            # The batch itself has to be readable; a record inside it that is not is refused on its
            # own by push(), so the rest of the batch still lands.
            if not isinstance(recs, list) or not all(isinstance(r, dict) for r in recs):
                return self._send(400, {"error": "records must be a list of records"})
            if len(recs) > MAX_PUSH_RECORDS:
                return self._send(413, {"error": "too many records in one push (max %d)" % MAX_PUSH_RECORDS})
            res = push(recs, me)
            # A single-record push that was refused still answers 403, because
            # that is the shape older clients read to decide to quarantine.
            # A BATCH never 403s: some of it may have been applied and committed,
            # and the `refused` list says precisely which records were not — so
            # the client quarantines those and keeps the rest.
            if len(recs) == 1 and res.get("applied", 0) == 0 and res.get("rejected", 0):
                return self._send(403, dict(res, error="role not permitted to write this record"))
            return self._send(200, res)

        if u.path == "/admin/import":
            # Restore a device backup into a fresh server.
            #
            # This exists because a normal /push CANNOT restore: push() stamps
            # _by/_byRole from the caller's token, so replaying one device's copy
            # of the garage would re-attribute all 2,800 records to whoever ran the
            # restore — destroying the actor trail the Pilferage Radar reads. Here
            # we call push() with actor=None so the provenance already inside the
            # backup is written through unchanged.
            #
            # Because that also bypasses the write matrix, it is gated three ways:
            # owner token, a secret only present in the host's env, and a refusal
            # to write into a database that already holds records.
            me = self._auth_user()
            if not me or me.get("role") != "owner":
                return self._send(403, {"error": "owner only"})
            want = os.environ.get("IMPORT_TOKEN", "")
            if not want or self.headers.get("X-Import-Token") != want:
                return self._send(403, {"error": "IMPORT_TOKEN not set on the server, or header missing/incorrect"})
            b = self._body(clean=False)
            recs = _asked(b, "records", list)
            if not b.get("force"):
                with _lock:
                    c = db()
                    # Exclude `users`: seed_users()/register_roster write PIN-free
                    # roster rows at every startup, so a genuinely fresh server is
                    # never literally empty. The guard is about operational data.
                    have = c.execute("SELECT COUNT(*) FROM records WHERE store<>'users'").fetchone()[0]
                    c.close()
                if have:
                    return self._send(409, {"error": "database is not empty", "records": have,
                                            "hint": "pass force:true only if you mean to merge into existing data"})
            return self._send(200, push(recs, None))

        if u.path == "/upload/delete":           # manager: delete replaced/removed photos
            me = self._auth_user()
            if not me:
                return self._send(401, {"error": "unauthorized"})
            if me["role"] not in ("owner", "supervisor", "crewmanager"):
                return self._send(403, {"error": "forbidden"})
            urls = _asked(self._body(), "urls", list)
            return self._send(200, {"ok": True, "removed": delete_uploads(urls[:200], me)})

        if u.path == "/upload":
            _me = self._auth_user()
            if not _me:
                return self._send(401, {"error": "unauthorized"})
            if self._rate_limited(_me, "upload"):
                return None
            if int(self.headers.get("Content-Length") or 0) > MAX_UPLOAD_BYTES:
                return self._send(413, {"error": f"upload too large (max {MAX_UPLOAD_BYTES // (1024*1024)} MB)"})
            data = self._body(clean=False).get("data") or ""
            if not isinstance(data, str) or not data.startswith("data:"):
                return self._send(400, {"error": "expected data URL"})
            _host = self.headers.get("Host", f"localhost:{PORT}")
            saved = save_upload(data, _host, "https" if self._https() else "http")
            code = 200 if "error" not in saved else (503 if saved.get("storage") else 400)
            return self._send(code, saved)

        if u.path == "/ai":          # server-side Anthropic proxy — keeps the API key OFF devices
            me = self._auth_user()
            if not me:
                return self._send(401, {"error": "unauthorized"})
            why = ai_allowed(me)
            if why:
                return self._send(403 if why == "forbidden" else 429, {"error": why})
            if not ANTHROPIC_API_KEY:
                return self._send(501, {"error": "AI not configured on server"})
            b = self._body()
            question = _asked(b, "question").strip()[:2000]
            context = _asked(b, "context").strip()
            biz = (_asked(b, "biz") or "the garage").strip()[:80]
            if not question:
                return self._send(400, {"error": "question required"})
            # The advisor with tools over the records (#7). The old one-shot answer below stays as the
            # fallback if the tool loop fails.
            try:
                return self._send(*advise(me, question, biz))
            except Exception as e:
                print("advisor with tools failed, answering without:", type(e).__name__)
            try:
                payload = json.dumps({
                    "model": AI_MODEL,           # never the caller's choice — it sets the bill
                    "max_tokens": 500,
                    "system": f"You are the operations advisor for {biz}, a bus maintenance garage in Jaipur, India. Be concise and practical, use rupee (Rs) figures, focus on cutting cost and pilferage. Max 6 sentences.",
                    "messages": [{"role": "user", "content": f"Current garage data:\n{context}\n\nQuestion: {question}"}],
                }).encode()
                req = urllib.request.Request("https://api.anthropic.com/v1/messages", data=payload, method="POST", headers={
                    "content-type": "application/json", "x-api-key": ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01"})
                with urllib.request.urlopen(req, timeout=30) as resp:
                    j = json.loads(resp.read())
                text = "".join(c.get("text", "") for c in (j.get("content") or [])).strip()
                return self._send(200, {"text": text})
            except Exception as e:
                return self._send(502, {"error": "AI upstream error"})

        if u.path == "/ai/vision":   # Claude vision — part-wear grading + serial OCR
            me = self._auth_user()
            if not me:
                return self._send(401, {"error": "unauthorized"})
            why = ai_allowed(me)
            if why:
                return self._send(403 if why == "forbidden" else 429, {"error": why})
            if not ANTHROPIC_API_KEY:
                return self._send(501, {"error": "AI not configured on server"})
            b = self._body()
            image = _asked(b, "image")            # data URL: data:image/jpeg;base64,XXXX
            prompt = _asked(b, "prompt").strip()
            if not image.startswith("data:") or "," not in image or not prompt:
                return self._send(400, {"error": "image (data URL) and prompt required"})
            try:
                header, b64 = image.split(",", 1)
                media = header.split(";")[0].split(":")[1] if ":" in header else "image/jpeg"
                payload = json.dumps({
                    "model": AI_MODEL,
                    "max_tokens": 300,
                    "messages": [{"role": "user", "content": [
                        {"type": "image", "source": {"type": "base64", "media_type": media, "data": b64}},
                        {"type": "text", "text": prompt},
                    ]}],
                }).encode()
                req = urllib.request.Request("https://api.anthropic.com/v1/messages", data=payload, method="POST", headers={
                    "content-type": "application/json", "x-api-key": ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01"})
                with urllib.request.urlopen(req, timeout=40) as resp:
                    j = json.loads(resp.read())
                text = "".join(c.get("text", "") for c in (j.get("content") or [])).strip()
                return self._send(200, {"text": text})
            except Exception as e:
                return self._send(502, {"error": "AI vision upstream error"})

        if u.path == "/push/subscribe":              # browser registers for web-push
            me = self._auth_user()
            if not me:
                return self._send(401, {"error": "unauthorized"})
            b = self._body(clean=False)
            # Whose phone it is, the session says: the app at the root names a role, which is not read.
            if me["role"] not in MANAGER_ROLES:
                return self._send(403, {"ok": False, "error": "alerts are for the owner and the supervisors"})
            ok = alert_on(b.get("subscription"), b.get("lang"), me["id"])
            return self._send(200 if ok else 400, {"ok": ok})

        if u.path == "/push/unsubscribe":            # this phone is told no more
            me = self._auth_user()
            if not me:
                return self._send(401, {"error": "unauthorized"})
            alert_off(self._body(clean=False).get("endpoint"), me["id"])
            return self._send(200, {"ok": True})

        if u.path == "/push/test":                   # the app at the root: a test alert to the caller's own phones
            me = self._auth_user()
            if not me:
                return self._send(401, {"error": "unauthorized"})
            return self._send(200, {"ok": True, "sent": _alert("test", {}, test_of=me["id"]), "webpush": _WEBPUSH})

        if u.path == "/its/lookup":                  # owner/supervisor: PNRs of untraced reviews -> ITS
            me = self._auth_user()
            if not me:
                return self._send(401, {"error": "unauthorized"})
            if me["role"] not in ("owner", "supervisor"):
                return self._send(403, {"error": "forbidden"})
            b = self._body()
            if b.get("diag") and me["role"] == "owner":
                return self._send(*its_lookup_diag(_asked(b, "pnrs", list)))
            code, res = its_lookup_batch(_asked(b, "pnrs", list), me)
            return self._send(code, res)

        if u.path in ("/claim/preview", "/claim/send", "/claim/import-old"):   # insurance-claim-mail-contract.md §2
            me = self._auth_user()
            if not me:
                return self._send(401, {"ok": False, "code": "unauthorized", "error": "unauthorized"})
            if self._rate_limited(me, "sync"):
                return None
            fn = {"/claim/preview": claim_preview, "/claim/send": claim_send,
                  "/claim/import-old": claim_import_old}[u.path]
            return self._send(*fn(me, self._body()))

        if u.path == "/ai/bill":                     # read a supplier bill photo (store/owner/supervisor)
            me = self._auth_user()
            if not me:
                return self._send(401, {"error": "unauthorized"})
            try:
                return self._send(*read_bill(me, str((self._body() or {}).get("photo") or "")))
            except urllib.error.HTTPError as e:
                return self._send(502, {"error": "Claude answered %s" % e.code})
            except Exception as e:
                return self._send(502, {"error": "AI upstream error: %s" % type(e).__name__})

        if u.path == "/bus/tick":                    # bus timing: the scheduler only (ai-jobs.yml)
            if not _ai_trigger_ok(self.headers.get("Authorization") or ""):
                return self._send(401, {"error": "unauthorized"})
            return self._send(*bus_tick())

        if u.path in ("/bus/assign", "/bus/map"):    # bus timing corrections (owner, supervisor)
            me = self._auth_user()
            if not me:
                return self._send(401, {"error": "unauthorized"})
            if me["role"] not in BUS_TIMING_ROLES:
                return self._send(403, {"error": "forbidden"})
            if self._rate_limited(me, "sync"):
                return None
            fn = bus_assign if u.path == "/bus/assign" else bus_map
            return self._send(*fn(self._body()))

        if u.path == "/ai/digest":                   # the Monday summary (extension weekly, or the owner now)
            h = self.headers.get("Authorization") or ""
            force = False
            if not (_ai_trigger_ok(h)):
                me = self._auth_user()
                if not me:
                    return self._send(401, {"error": "unauthorized"})
                if me["role"] not in ("owner", "supervisor"):
                    return self._send(403, {"error": "forbidden"})
                force = bool((self._body() or {}).get("now"))     # "Write now" from the app
            try:
                return self._send(*digest_tick(force=force))
            except urllib.error.HTTPError as e:
                return self._send(502, {"error": "Claude answered %s" % e.code})
            except Exception as e:
                return self._send(502, {"error": "AI upstream error: %s" % type(e).__name__})

        if u.path == "/ai/coaching":                 # draft this week's coaching notes (extension or office)
            h = self.headers.get("Authorization") or ""
            if not (_ai_trigger_ok(h)):
                me = self._auth_user()
                if not me:
                    return self._send(401, {"error": "unauthorized"})
                if me["role"] not in COACH_DECIDERS:
                    return self._send(403, {"error": "forbidden"})
            try:
                return self._send(*coach_ai_tick())
            except urllib.error.HTTPError as e:
                return self._send(502, {"error": "Claude answered %s" % e.code})
            except Exception as e:
                return self._send(502, {"error": "AI upstream error: %s" % type(e).__name__})

        if u.path == "/ai/coaching/decide":          # approve or skip a note (crew manager / owner / supervisor)
            me = self._auth_user()
            if not me:
                return self._send(401, {"error": "unauthorized"})
            return self._send(*coach_decide(me, self._body()))

        if u.path == "/ai/reports":                  # draft job cards from driver reports (extension or office)
            h = self.headers.get("Authorization") or ""
            if not (_ai_trigger_ok(h)):
                me = self._auth_user()
                if not me:
                    return self._send(401, {"error": "unauthorized"})
                if me["role"] not in ("owner", "supervisor"):
                    return self._send(403, {"error": "forbidden"})
            try:
                return self._send(*report_ai_tick())
            except urllib.error.HTTPError as e:
                return self._send(502, {"error": "Claude answered %s" % e.code})
            except Exception as e:
                return self._send(502, {"error": "AI upstream error: %s" % type(e).__name__})

        if u.path == "/ai/core":                     # look at returned old-part photos (extension or office)
            h = self.headers.get("Authorization") or ""
            if not (_ai_trigger_ok(h)):
                me = self._auth_user()
                if not me:
                    return self._send(401, {"error": "unauthorized"})
                if me["role"] not in ("owner", "supervisor"):
                    return self._send(403, {"error": "forbidden"})
            try:
                return self._send(*core_ai_tick())
            except urllib.error.HTTPError as e:
                return self._send(502, {"error": "Claude answered %s" % e.code})
            except Exception as e:
                return self._send(502, {"error": "AI upstream error: %s" % type(e).__name__})

        if u.path == "/ai/gate":                     # look at gate check photos (extension or office)
            h = self.headers.get("Authorization") or ""
            if not (_ai_trigger_ok(h)):
                me = self._auth_user()
                if not me:
                    return self._send(401, {"error": "unauthorized"})
                if me["role"] not in ("owner", "supervisor"):
                    return self._send(403, {"error": "forbidden"})
            try:
                return self._send(*gate_ai_tick())
            except urllib.error.HTTPError as e:
                return self._send(502, {"error": "Claude answered %s" % e.code})
            except Exception as e:
                return self._send(502, {"error": "AI upstream error: %s" % type(e).__name__})

        if u.path == "/ai/insurance":                # the insurance reminders on WhatsApp (the scheduler)
            h = self.headers.get("Authorization") or ""
            if not (_ai_trigger_ok(h)):
                me = self._auth_user()
                if not me:
                    return self._send(401, {"error": "unauthorized"})
                if me["role"] not in ("owner", "supervisor"):
                    return self._send(403, {"error": "forbidden"})
            try:
                return self._send(*insurance_tick())
            except Exception as e:
                return self._send(502, {"error": "insurance reminders failed: %s" % type(e).__name__})

        if u.path == "/ai/names":                    # match typed redBus names to crew (extension or office)
            h = self.headers.get("Authorization") or ""
            if not (_ai_trigger_ok(h)):
                me = self._auth_user()
                if not me:
                    return self._send(401, {"error": "unauthorized"})
                if me["role"] not in ("owner", "supervisor", "crewmanager"):
                    return self._send(403, {"error": "forbidden"})
            try:
                return self._send(*names_ai_tick())
            except urllib.error.HTTPError as e:
                return self._send(502, {"error": "Claude answered %s" % e.code})
            except Exception as e:
                return self._send(502, {"error": "AI upstream error: %s" % type(e).__name__})

        if u.path == "/ai/reviews":                  # read new reviews for whose fault (extension or owner)
            h = self.headers.get("Authorization") or ""
            by_token = _ai_trigger_ok(h)
            if not by_token:
                me = self._auth_user()
                if not me:
                    return self._send(401, {"error": "unauthorized"})
                if me["role"] not in ("owner", "supervisor"):
                    return self._send(403, {"error": "forbidden"})
            b = self._body()
            try:
                if isinstance(b, dict) and b.get("diag"):
                    return self._send(*review_ai_diag())
                if isinstance(b, dict) and b.get("retry"):
                    return self._send(*review_ai_retry())
                return self._send(*review_ai_tick())
            except urllib.error.HTTPError as e:
                return self._send(502, {"error": "Claude answered %s" % e.code})
            except Exception as e:
                return self._send(502, {"error": "AI upstream error: %s" % type(e).__name__})

        if u.path == "/redpro/ingest":               # the office collector posts redPro data here
            if not _REDPRO_TOKEN_OK:
                return self._send(503, {"error": "redpro ingest disabled — set REDPRO_INGEST_TOKEN"})
            h = self.headers.get("Authorization") or ""
            if not _secret_eq(h, "Bearer " + REDPRO_INGEST_TOKEN):
                return self._send(401, {"error": "unauthorized"})
            res = ingest_redpro(self._body())
            return self._send(200 if res.get("ok") else 400, res)

        if u.path == "/gps/ingest":                  # GPS provider pushes telemetry here
            if not _GPS_TOKEN_OK:                     # no real token configured → ingest disabled
                return self._send(503, {"error": "gps ingest disabled — set GPS_INGEST_TOKEN"})
            # Constant time, as the other token checks here: `!=` stops at the first character that
            # differs, so how long a refusal took told the sender how much of a guess was right
            # (server-bugs report, M1). As bytes, because compare_digest raises on two str with
            # anything outside ASCII in them, and a header holds whatever its sender put there.
            h = (self.headers.get("Authorization") or "").encode("utf-8", "surrogatepass")
            if not hmac.compare_digest(h, ("Bearer " + GPS_INGEST_TOKEN).encode("utf-8", "surrogatepass")):
                return self._send(401, {"error": "unauthorized"})
            b = self._body()
            events = b.get("events") if isinstance(b, dict) else None
            if not isinstance(events, list):
                return self._send(400, {"error": "expected {events:[...]}"})
            return self._send(200, ingest_gps(events))

        # Echo the path the process actually received. Behind a platform that
        # rewrites URLs (Vercel routes everything to one function) the request the
        # handler sees is not always the one the client sent, and without this the
        # symptom is an unexplainable 404 on a route that demonstrably exists.
        self._send(404, {"error": "not found", "sawPath": self.path,
                         "sawMethod": self.command})

    def log_message(self, *a):
        pass


# Vercel's Python runtime serves a module-level `BaseHTTPRequestHandler` subclass
# named `handler`. The api/index.py entry re-exports this. On serverless there's
# no long-lived process: schema lives in the shared Turso DB (created already),
# live GPS is re-read per request via _gps_hydrate(), so no startup step is run.
handler = Handler


if __name__ == "__main__":
    try:
        db().close()
    except DatabaseUnavailable as e:
        # Exit non-zero so the platform marks the deploy failed and keeps routing
        # to the previous healthy container, instead of promoting a broken one.
        print("FATAL: " + str(e))
        raise SystemExit(1)
    _record_boot()                   # evidence for /health: did storage survive a restart?
    if not ENABLE_DEMO_SEED:
        print("ENABLE_DEMO_SEED is not 1 → no demo staff accounts; published demo PINs are refused")
    bootstrap()                      # same path serverless takes
    os.makedirs(UPLOADS, exist_ok=True)
    if ALLOWED_ORIGINS == "*":
        print("WARNING: ALLOWED_ORIGIN=* (open CORS). Unset it to lock to the PWA domain before production.")
    else:
        print("CORS locked to: " + ", ".join(ALLOWED_ORIGINS) + " (+ any localhost port for dev)")
    if not _GPS_TOKEN_OK:
        print("NOTE: GPS_INGEST_TOKEN not set (or demo) → /gps/ingest is disabled.")
    print(f"AI advisor proxy: {'ENABLED (/ai)' if ANTHROPIC_API_KEY else 'disabled (set ANTHROPIC_API_KEY)'}")
    print(f"DB: {'Turso (libSQL, persistent)' if _USE_TURSO else DB + ' — local SQLite (EPHEMERAL on Render free; set TURSO_URL+TURSO_AUTH_TOKEN to persist)'}")
    print(f"Garage Saathi sync server on http://0.0.0.0:{PORT}  (uploads: {UPLOADS}/)")
    ThreadingHTTPServer(("0.0.0.0", PORT), Handler).serve_forever()
