#!/usr/bin/env python3
"""Half an emoji or a NUL in a record is cleaned at /push, and a row the pull cannot read never stops a sync.

The server-bugs report of 17 Dec, C1. Next cuts long free text with String.slice, which counts UTF-16
units and can cut an emoji in half; Chrome's JSON.stringify then sends the half as "\\ud83d". A NUL
can be typed or pasted. push() stored either as sent. SQLite does not mind, but Postgres jsonb refuses
the row, and the pulls that filter on a field of the record (a mechanic's job cards, a crew member's
own attendance) cast every row of that store in range: one half emoji in one job card made every
mechanic's pull fail, every four seconds, until somebody rewrote the card. A failed pull never moves
the cursor, so no device could get past it.

What must hold:
  - a record with half a surrogate pair or a NUL anywhere in its data, keys included, is stored
    clean: the half becomes U+FFFD and the NUL is removed, and a whole emoji is left alone;
  - a cleaned record that wins is stamped later than it was sent, so the device that sent it pulls
    the clean copy back; a clean record keeps its stamp, and a stale one is still refused as stale;
  - a row already stored that the pull's own-rows SQL cannot read does not fail the pull: the page
    is read without that SQL (redact_for is the boundary, and still applies), a row that is not
    JSON at all is left out, and the cursor moves past both.

SQLite reads the half emoji without complaint, so the pull half is shown here with a row that is not
JSON, which fails the same SQL the same way. test_pg_live.py runs the real thing on Postgres.

Runs a real server on loopback against a throwaway SQLite file, on a port the OS picks.

    /usr/bin/python3 test_clean_text.py
"""
import contextlib
import io
import json
import os
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request

os.environ["DB_PATH"] = tempfile.mktemp(suffix=".db")
os.environ["UPLOADS_DIR"] = tempfile.mkdtemp(prefix="gs-cleantext-up-")
os.environ.pop("ENABLE_DEMO_SEED", None)
for _k in ("DATABASE_URL", "TURSO_URL", "TURSO_DATABASE_URL"):
    os.environ.pop(_k, None)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import sync_server as S  # noqa: E402

FAILS = []
BASE = ""                          # set once the server is listening


def check(label, cond, detail=""):
    print("  %s  %s" % ("ok " if cond else "FAIL", label))
    if not cond:
        if detail:
            print("        " + detail)
        FAILS.append(label)


def req(method, path, body=None, token=None, raw=None):
    """(status, JSON body or raw bytes). (None, why) when the server closed the socket with no answer."""
    h = {"Content-Type": "application/json"}
    if token:
        h["Authorization"] = "Bearer " + token
    data = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
    r = urllib.request.Request(BASE + path, data=data, method=method, headers=h)
    try:
        with urllib.request.urlopen(r, timeout=20) as resp:
            status, payload = resp.status, resp.read()
    except urllib.error.HTTPError as e:
        status, payload = e.code, e.read()
    except Exception as e:
        return None, repr(e)
    try:
        return status, json.loads(payload)
    except ValueError:
        return status, payload


def rec(store, rid, data, upd):
    return {"store": store, "id": rid, "data": dict(data, id=rid), "updatedAt": upd}


def push(token, recs):
    return req("POST", "/push", {"deviceId": "dev-clean", "records": recs}, token=token)


def row(store, rid):
    """(stored text, envelope updatedAt), or (None, None)."""
    c = S.db()
    got = c.execute("SELECT data, updatedAt FROM records WHERE store=? AND id=?", (store, rid)).fetchone()
    c.close()
    return (got[0], got[1]) if got else (None, None)


def postgres_could_store(v):
    """Whether every string in v, keys too, is text Postgres jsonb accepts: valid UTF-8 and no NUL."""
    todo = [v]
    while todo:
        x = todo.pop()
        if isinstance(x, str):
            if "\x00" in x:
                return False
            try:
                x.encode("utf-8")
            except UnicodeEncodeError:
                return False
        elif isinstance(x, dict):
            todo.extend(x.keys())
            todo.extend(x.values())
        elif isinstance(x, list):
            todo.extend(x)
    return True


def drain(token, since=0):
    """Pull until `more` is false: (status of the last pull, records by store|id, cursor)."""
    got = {}
    for _ in range(50):
        st, page = req("GET", "/pull?since=%d" % since, token=token)
        if st != 200 or not isinstance(page, dict):
            return st, got, since
        for r in page["records"]:
            got[r["store"] + "|" + r["id"]] = r
        since = page["maxRev"]
        if not page.get("more"):
            return st, got, since
    return st, got, since


class _Tee(io.TextIOBase):
    def __init__(self, real, buf):
        self.real, self.buf = real, buf

    def write(self, s):
        self.buf.write(s)
        return self.real.write(s)

    def flush(self):
        self.real.flush()


@contextlib.contextmanager
def server_log():
    """Everything printed to stdout or stderr inside the block, the server's threads included."""
    buf = io.StringIO()
    out, err = sys.stdout, sys.stderr
    sys.stdout, sys.stderr = _Tee(out, buf), _Tee(err, buf)
    try:
        yield buf
        time.sleep(0.2)
    finally:
        sys.stdout, sys.stderr = out, err


def main():
    global BASE
    from http.server import ThreadingHTTPServer
    S.bootstrap()
    srv = ThreadingHTTPServer(("127.0.0.1", 0), S.Handler)
    BASE = "http://127.0.0.1:%d" % srv.server_address[1]
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    time.sleep(0.3)
    # Logins with PINs made up for this run, so no PIN is written in this file.
    who = {}
    for name, role in (("owner", "owner"), ("sup", "supervisor"), ("m1", "mechanic"), ("m2", "mechanic"),
                       ("cond", "conductor")):
        pin = S.random_pin()
        u = S.create_user("Clean " + name, role, pin)
        who[name] = (u["id"], S.do_login(u["id"], pin)["token"])
    owner, sup, m1, cond = who["owner"][1], who["sup"][1], who["m1"][1], who["cond"][1]
    m2_id = who["m2"][0]
    now = S.now_ms()

    print("C1. A record with half an emoji or a NUL in it is stored clean")
    card = {"busId": "bus-1", "problem": "AC", "status": "open", "assignees": [{"userId": m2_id}],
            "remark": "pads\ud83d",                     # what slice(0, 5) leaves of 'pads' + an emoji
            "parts": [{"name": "shoe", "note": "worn\udc00 out"}],
            "fitter\u0000": "Ra\u0000mesh",
            "summary": "AC fixed \U0001F600"}           # a whole emoji, which must be left alone
    sent_at = now - 60000
    st, body = push(sup, [rec("jobcards", "jc-half", card, sent_at)])
    check("the supervisor's card is taken (answered %s)" % st,
          st == 200 and isinstance(body, dict) and body.get("applied") == 1, "%r" % (body,))
    text, upd = row("jobcards", "jc-half")
    data = json.loads(text) if text else {}
    check("the stored copy is text Postgres can read as jsonb", bool(text) and postgres_could_store(data),
          (text or "")[:200])
    check("  ...half an emoji is U+FFFD, wherever it was", data.get("remark") == "pads\ufffd"
          and (data.get("parts") or [{}])[0].get("note") == "worn\ufffd out", "%r" % (data,))
    check("  ...a NUL is gone, from the key and the value", data.get("fitter") == "Ramesh"
          and "fitter\x00" not in data, "%r" % (data,))
    check("  ...and a whole emoji is left as it was", data.get("summary") == "AC fixed \U0001F600",
          "%r" % (data.get("summary"),))
    st, got, _ = drain(sup)
    mine = (got.get("jobcards|jc-half") or {}).get("data") or {}
    check("the supervisor's next pull carries the clean copy", st == 200 and mine.get("remark") == "pads\ufffd"
          and mine.get("updatedAt") == upd, "%s %r" % (st, mine))

    # The stamp, on a store whose write guard corrects nothing: a job card's guard re-stamps every write it
    # merges, so a job card would show the guard's stamp whatever the cleaning did.
    st, body = push(owner, [rec("buses", "bus-half", {"regNo": "RJ14 H 1", "note": "brake\ud83d"}, sent_at)])
    text, upd = row("buses", "bus-half")
    data = json.loads(text) if text else {}
    check("a bus whose note ends in half an emoji is stored clean (answered %s)" % st,
          st == 200 and data.get("note") == "brake\ufffd", (text or "")[:200])
    check("  ...stamped later than it was sent, so the owner's device takes the clean copy back",
          upd is not None and upd > sent_at and data.get("updatedAt") == upd, "sent %s, stored %s / %s"
          % (sent_at, upd, data.get("updatedAt")))
    st, got, _ = drain(owner)
    mine = (got.get("buses|bus-half") or {}).get("data") or {}
    check("  ...and the owner's next pull carries it, with that stamp",
          st == 200 and mine.get("note") == "brake\ufffd" and mine.get("updatedAt") == upd, "%s %r" % (st, mine))
    st, body = push(owner, [rec("buses", "bus-plain", {"regNo": "RJ14 P 1", "note": "brake"}, sent_at)])
    text, upd = row("buses", "bus-plain")
    check("a bus with nothing to clean keeps the stamp it was sent with", st == 200 and upd == sent_at,
          "%s: sent %s, stored %s" % (st, sent_at, upd))
    _, upd_before = row("buses", "bus-half")
    st, body = push(owner, [rec("buses", "bus-half", {"regNo": "RJ14 H 1", "note": "old\ud83d"}, sent_at - 1000)])
    stale = [r for r in (body or {}).get("refused") or [] if r.get("id") == "bus-half"] if isinstance(body, dict) else []
    text, upd = row("buses", "bus-half")
    check("an older copy that also needs cleaning is still refused as stale, not stamped past the newer one",
          len(stale) == 1 and stale[0].get("reason") == "stale" and upd == upd_before
          and json.loads(text).get("note") == "brake\ufffd", "%s %r" % (st, body))
    st, got, _ = drain(m1)
    check("a mechanic who is not on the card still pulls", st == 200, "answered %s" % st)

    print("\nA row the pull's SQL cannot read is stepped over, not stopped at")
    for name in ("cond", "m1"):
        st, body = push(who[name][1], [rec("attendance", "att-" + name, {"userId": who[name][0], "at": now}, now)])
        check("%s's own check-in is taken (answered %s)" % (name, st), st == 200, "%r" % (body,))
    c = S.db()
    base = c.execute("SELECT COALESCE(MAX(rev),0) FROM records").fetchone()[0]
    for n, (store, rid, text) in enumerate((
            ("jobcards", "jc-torn", '{"id":"jc-torn","assignees":[{"userId":"' + m2_id),
            ("attendance", "att-torn", '{"id":"att-torn","userId":"' + who["cond"][0] + '","at":'))):
        c.execute("INSERT INTO records(store,id,data,updatedAt,rev) VALUES(?,?,?,?,?)",
                  (store, rid, text, now, base + 1 + n))
    c.commit()
    c.close()
    torn_rev = base + 2
    st, body = push(sup, [rec("buses", "bus-later", {"regNo": "RJ14 L 1"}, now)])
    check("a record written after them lands", st == 200, "%s %r" % (st, body))
    cursors = {}
    for name, tok in (("mechanic", m1), ("conductor", cond), ("owner", owner)):
        with server_log() as log:
            st, got, cursor = drain(tok)
        cursors[name] = cursor
        text = log.getvalue()
        check("the %s's pull answers (%s)" % (name, st), st == 200)
        check("  ...and the cursor is past both rows", cursor > torn_rev, "cursor %s, rows at %s and %s"
              % (cursor, torn_rev - 1, torn_rev))
        if name != "conductor":                        # a conductor may not read buses at all
            check("  ...so it reaches the record written after them", "buses|bus-later" in got)
        check("  ...and neither torn row was sent", "jobcards|jc-torn" not in got and "attendance|att-torn" not in got)
        if name == "owner":
            check("the log names a row it could not read, by store, id and rev, without its contents",
                  "jc-torn" in text and str(torn_rev - 1) in text and m2_id not in text, "log was %r" % text[-400:])
    page = S.pull(torn_rev - 2, limit=1, actor={"id": who["owner"][0], "role": "owner"})
    check("a full page whose only row could not be read moves the cursor to that row, not to the end",
          page["records"] == [] and page["maxRev"] == torn_rev - 1 and page["more"] is True,
          "%r" % ({k: page[k] for k in ("maxRev", "more", "tableMax")},))
    st, got, _ = drain(cond)
    check("read without the SQL, the conductor still gets their own check-in and nobody else's",
          st == 200 and "attendance|att-cond" in got and "attendance|att-m1" not in got, "%s %r" % (st, sorted(got)))
    st, got, _ = drain(m1)
    check("and the mechanic gets no job card they are not on", st == 200 and "jobcards|jc-half" not in got
          and "jobcards|jc-clean" not in got, "%s %r" % (st, sorted(got)))
    st, body = push(cond, [rec("attendance", "att-cond-2", {"userId": who["cond"][0], "at": now + 1}, now + 1)])
    st, got, _ = drain(cond, since=cursors["conductor"])
    check("past those rows, the conductor's pull is narrowed in SQL again and brings their next check-in",
          st == 200 and "attendance|att-cond-2" in got, "%s %r" % (st, sorted(got)))

    srv.shutdown()
    print("\nRESULT: " + ("ALL PASS" if not FAILS else "%d FAILED -> %s" % (len(FAILS), FAILS)))
    return 1 if FAILS else 0


if __name__ == "__main__":
    sys.exit(main())
