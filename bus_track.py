"""Our buses' positions to Mahalaxmi OS: `bus_track` every 2 minutes, `stop_where` once for each stop.

The contract is mahalaxmi-gds docs/tools/bus-track.md and docs/tools-api.md; what this is, how it is switched on and what
happens when it breaks is docs/v2/plan/bus-track-sender.md. Off unless MAHALAXMI_OS_URL and MAHALAXMI_OS_KEY are set.

The host starts a run every 2 minutes (vercel.json, GET /bus/track), and a run may land in any container, in two at once, or
be killed half way. So everything it must remember is in the database, and a message is stored before it is first sent:

  bt_track_run     one row: whose turn it is and until when, when something was last sent and answered, what stopped it
  bt_track_cursor  for each bus the time of its newest position in a message that was answered with 200
  bt_track_out     the messages without an answer yet, as the bytes to send; and those refused, which hold their buses
  bt_track_stops   the place of each stop as it was last told

`with_db(fn)` gives fn a connection and takes it back (sync_server._bus_db). No connection and no lock is held while a
message is under way or the run waits, so a slow Mahalaxmi OS keeps nobody else waiting, /gps/ingest least of all.
"""
import hashlib
import http.client
import json
import re
import socket
import threading
import time
import uuid
from collections import namedtuple
from urllib.parse import urlsplit

import bustime_store as B

SCHEMA = (
    """CREATE TABLE IF NOT EXISTS bt_track_run(
        id INTEGER PRIMARY KEY, owner TEXT, until BIGINT NOT NULL, setup TEXT, sent_at BIGINT NOT NULL DEFAULT 0,
        answered_at BIGINT, stops_at BIGINT NOT NULL DEFAULT 0, stopped TEXT, alarm TEXT, alarm_at BIGINT)""",
    """CREATE TABLE IF NOT EXISTS bt_track_cursor(reg TEXT PRIMARY KEY, at BIGINT NOT NULL)""",
    """CREATE TABLE IF NOT EXISTS bt_track_out(
        id TEXT PRIMARY KEY, what TEXT NOT NULL, body TEXT NOT NULL, about TEXT NOT NULL, at BIGINT NOT NULL,
        made BIGINT NOT NULL, tries INTEGER NOT NULL, next_at BIGINT NOT NULL, refused TEXT)""",
    """CREATE TABLE IF NOT EXISTS bt_track_stops(
        service_id TEXT NOT NULL, town TEXT NOT NULL, lat4 INTEGER NOT NULL, lng4 INTEGER NOT NULL, at BIGINT NOT NULL,
        why TEXT, PRIMARY KEY(service_id, town))""",
)
TABLES = ("bt_track_run", "bt_track_cursor", "bt_track_out", "bt_track_stops")

MIN, HOUR = 60 * 1000, 3600 * 1000
POINTS, BUSES, BYTES = 550, 40, 20000       # of one message
PLATE = 20                                  # signs
OLDEST = 47 * HOUR
PACE = 3000                                 # between two messages: 20 a minute at most
AGAIN = {"bus_track": (30, 60, 120, 300), "stop_where": (60, 300, 900, 3600)}       # seconds; the last one over and over
STOPS_EVERY = HOUR                          # bt_stops changes only when somebody imports a timetable
RUN = 100 * 1000                            # a run begins nothing after this long: the next one comes at 120 s
WAIT = 60 * 1000                            # ...and waits at most this long for a message's next turn
TURN = 120 * 1000                           # a run that died keeps the turn so long. Longer than WAIT and than one sending
TIMEOUT, WHOLE = 10, 20                     # seconds: for Mahalaxmi OS to say anything, and for its whole answer
SILENT = HOUR                               # without an answer for so long is an alarm
RAISE = HOUR                                # an alarm fails .github/workflows/health.yml, which mails, for so long

Cfg = namedtuple("Cfg", "https host port path key setup")


def settings(env):
    """Where to send and with what key, or None: switched off. Half a switch, a key no header can carry, and an address
    that would send the key in the clear are off too (note() says which)."""
    return _read(env)[0]


def note(env):
    return _read(env)[1]


def _read(env):
    url, key = (env.get("MAHALAXMI_OS_URL") or "").strip(), (env.get("MAHALAXMI_OS_KEY") or "").strip()
    if not url or not key:
        return None, "MAHALAXMI_OS_URL and MAHALAXMI_OS_KEY are not both set" if url or key else ""
    if not re.fullmatch(r"[\x21-\x7e]+", key):
        return None, "MAHALAXMI_OS_KEY has a sign in it that no key has"
    try:
        u = urlsplit(url)
        host, port = u.hostname, u.port
    except ValueError:
        host = None
    if not host or not (u.scheme == "https" or (u.scheme == "http" and host in ("localhost", "127.0.0.1"))):
        return None, "MAHALAXMI_OS_URL is not an https address"
    path = "/from/tools" if u.path in ("", "/") else u.path
    # What was refused is tried again when one of these changes: a person has done something about it.
    setup = hashlib.sha256("\n".join((url, key, env.get("VERCEL_DEPLOYMENT_ID") or env.get("VERCEL_URL") or "")).encode()).hexdigest()[:16]
    return Cfg(u.scheme == "https", host, port, path, key, setup), ""


def ensure_schema(c):
    for sql in SCHEMA:
        c.execute(sql)
    c.commit()


# ---------------------------------------------------------------- the line to Mahalaxmi OS

def post(cfg, body, timeout=TIMEOUT, whole=WHOLE):
    """(status, body): (0, why) when there was no answer. Never raises, follows no redirect (the key would go with it),
    and ends after `whole` seconds also when the answer comes a byte at a time."""
    conn = (http.client.HTTPSConnection if cfg.https else http.client.HTTPConnection)(cfg.host, cfg.port, timeout=timeout)
    cut, over = None, threading.Event()
    try:
        conn.connect()
        cut = threading.Timer(whole, _shut, (conn.sock, over))
        cut.daemon = True
        cut.start()
        conn.request("POST", cfg.path, body, {"Authorization": "Bearer " + cfg.key, "Content-Type": "application/json"})
        r = conn.getresponse()
        raw = r.read(4000)
        if over.is_set():           # Linux reads a line that was cut off as the end of the answer, and a 200 as a whole one
            raise TimeoutError
        return r.status, raw
    except Exception as e:
        return 0, type(e).__name__.encode()
    finally:
        if cut:
            cut.cancel()
        conn.close()


def _shut(sock, over):
    over.set()
    try:
        sock.shutdown(socket.SHUT_RDWR)
    except Exception:
        pass


# ---------------------------------------------------------------- the messages

def _dump(m):
    return json.dumps(m, ensure_ascii=False, separators=(",", ":"))


def _message(what, at, **fields):
    return dict({"id": "gs-" + str(uuid.uuid4()), "what": what, "at": B.ms_to_ist(at, "%Y-%m-%dT%H:%M:%S+05:30")}, **fields)


def pack(rows):
    """(tracks, {bus: its newest position here}, whether some were left) of positions sorted oldest first. A bus past the
    fortieth waits for the next message, where its points are the oldest."""
    tracks, upto, size, n, left = {}, {}, 200, 0, False       # 200: everything of the message but its tracks
    for reg, at, lat, lng, speed in rows:
        if reg not in tracks and len(tracks) == BUSES:
            left = True
            continue
        p = [at // 1000, round(lat * 10000), round(lng * 10000), max(0, round(speed or 0))]
        more = len(_dump(p)) + 1 + (0 if reg in tracks else len(_dump({"bus": reg, "points": []}).encode()) + 1)
        if n == POINTS or size + more > BYTES:
            left = True
            break
        tracks.setdefault(reg, []).append(p)
        upto[reg] = at
        size, n = size + more, n + 1
    return [{"bus": r, "points": p} for r, p in tracks.items()], upto, left


def _new_positions(c, now, upto):
    """The oldest positions not sent yet, two messages full at most, of every bus without a message under way. One short
    look into the index for each bus, in one statement: nothing that was sent before is read."""
    busy = set()
    for (about,) in c.execute("SELECT about FROM bt_track_out WHERE what='bus_track'").fetchall():
        busy.update(json.loads(about))
    floor = now - OLDEST
    at = dict(c.execute("SELECT reg, at FROM bt_track_cursor WHERE at > ?", (floor,)).fetchall())
    regs = [r for (r,) in c.execute("SELECT reg FROM gpslive ORDER BY reg").fetchall() if r and len(r) <= PLATE and r not in busy]
    rows, most = [], 2 * POINTS
    for i in range(0, len(regs), 200):
        part = regs[i:i + 200]
        one = ("SELECT reg, at, lat, lng, speed FROM (SELECT reg, at, lat, lng, speed FROM bt_pings WHERE reg=? AND at>? AND at<=? "
               "ORDER BY at LIMIT %d) AS b%d")
        rows += c.execute(" UNION ALL ".join(one % (most, k) for k in range(len(part))) + " ORDER BY at, reg LIMIT %d" % most,
                          [x for r in part for x in (r, at.get(r, floor), upto)]).fetchall()
    rows.sort(key=lambda r: (r[1], r[0]))
    return rows[:most], len(rows) >= most


def _stops_to_tell(c):
    """[(service, town, lat4, lng4)]: the place each town of each service is first reached at, where that was not told."""
    told = {(r[0], r[1]): (r[2], r[3]) for r in c.execute("SELECT service_id, town, lat4, lng4 FROM bt_track_stops").fetchall()}
    first = {}
    for sid, name, lat, lng in c.execute("SELECT service_id, name, lat, lng FROM bt_stops ORDER BY service_id, seq").fetchall():
        town = name.split(":")[0].strip()           # "Jaipur: Sindhi Camp", as bustime_its writes them
        if town and re.fullmatch(r"[0-9]+", sid):   # ITS's own number; a service typed in by hand may have none
            first.setdefault((sid, town), (round(lat * 10000), round(lng * 10000)))
    return [k + v for k, v in first.items() if told.get(k) != v]


# ---------------------------------------------------------------- one run

class _Run:
    def __init__(self, with_db, cfg, now, sleep):
        self.with_db, self.cfg, self.now, self.sleep = with_db, cfg, now, sleep
        self.me, self.began = uuid.uuid4().hex, now()
        self.silent = False             # something was not taken in this run: nothing new goes until it is
        self.tracks = True              # there may be new positions
        self.stops = None               # the stops to tell, once looked up
        self.out = {"ok": True, "on": True, "sent": 0, "points": 0, "notTaken": 0, "failed": 0}

    def db(self, fn):
        """One step in one transaction, committed before anything is sent for it."""
        def whole(c):
            out = fn(c)
            c.commit()
            return out
        return self.with_db(whole)

    def take(self, c):
        """This run's turn, or False: another has it."""
        t = self.began
        c.execute("INSERT INTO bt_track_run(id, owner, until) VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET owner=excluded.owner, "
                  "until=excluded.until WHERE bt_track_run.until < ?", (self.me, t + TURN, t))
        owner, setup = c.execute("SELECT owner, setup FROM bt_track_run WHERE id=1").fetchone()
        if owner == self.me and setup != self.cfg.setup:
            c.execute("UPDATE bt_track_run SET setup=?, stopped=NULL, alarm=NULL, alarm_at=NULL WHERE id=1", (self.cfg.setup,))
            c.execute("DELETE FROM bt_track_out WHERE refused IS NOT NULL")
        return owner == self.me

    def let_go(self, c):
        c.execute("UPDATE bt_track_run SET until=0 WHERE id=1 AND owner=?", (self.me,))

    def step(self, c):
        """What to do now: ("send", id, what, body, tries), ("wait", until), or None, the run is over. What is to be sent is
        stored, and counted as sent, before this returns. The first statement takes the row of the turn until the commit,
        so a run that has lost its turn stores nothing."""
        t = self.now()
        c.execute("UPDATE bt_track_run SET until=? WHERE id=1 AND owner=?", (t + TURN, self.me))
        owner, sent_at, stops_at, stopped = c.execute("SELECT owner, sent_at, stops_at, stopped FROM bt_track_run WHERE id=1").fetchone()
        if owner != self.me or stopped or t - self.began > RUN:
            return None
        pace = ("wait", sent_at + PACE) if t < sent_at + PACE else None
        waiting = c.execute("SELECT id, what, tries, next_at, refused, at FROM bt_track_out ORDER BY next_at").fetchall()
        for w in [w for w in waiting if w[4] is None and w[5] < t - OLDEST]:
            c.execute("DELETE FROM bt_track_out WHERE id=?", (w[0],))
            waiting.remove(w)
            print("bus-track: gave up a %s after %d tries: it is older than 47 hours" % (w[1], w[2]), flush=True)
        due = next((w for w in waiting if w[4] is None), None)
        if due and due[3] <= t:
            if pace:
                return pace
            body = c.execute("SELECT body FROM bt_track_out WHERE id=?", (due[0],)).fetchone()[0]
            return self._claim(c, t, due[0], due[1], body, due[2] + 1)
        if not self.silent and self.tracks:
            if pace:
                return pace
            rows, more = _new_positions(c, t, self.began)
            tracks, upto, left = pack(rows)
            self.tracks = more or left
            if tracks:
                at = max(upto.values())
                return self._store(c, t, _message("bus_track", at, tracks=tracks), upto, at)
            self.tracks = False
        if not self.silent and not any(w[1] == "stop_where" for w in waiting):
            if self.stops is None:
                self.stops = _stops_to_tell(c) if t - stops_at >= STOPS_EVERY else []
                if not self.stops and t - stops_at >= STOPS_EVERY:
                    c.execute("UPDATE bt_track_run SET stops_at=? WHERE id=1", (t,))
            if self.stops:
                if pace:
                    return pace
                sid, town, lat4, lng4 = about = self.stops.pop(0)
                if not self.stops:
                    c.execute("UPDATE bt_track_run SET stops_at=? WHERE id=1", (t,))
                return self._store(c, t, _message("stop_where", t, service_no=int(sid), stop=town, lat4=lat4, lng4=lng4), about, t)
        if due and due[3] - t <= WAIT and due[3] - self.began <= RUN:
            return "wait", due[3]
        return None

    def _store(self, c, t, m, about, at):
        body = _dump(m)
        c.execute("INSERT INTO bt_track_out(id, what, body, about, at, made, tries, next_at) VALUES(?,?,?,?,?,?,0,?)",
                  (m["id"], m["what"], body, _dump(about), at, t, t))
        return self._claim(c, t, m["id"], m["what"], body, 1)

    def _claim(self, c, t, mid, what, body, tries):
        # If this process ends before it hears the answer, the message's next turn is already written down.
        c.execute("UPDATE bt_track_out SET tries=?, next_at=? WHERE id=?", (tries, t + WHOLE * 1000 + _wait(what, tries), mid))
        c.execute("UPDATE bt_track_run SET sent_at=? WHERE id=1", (t,))
        return "send", mid, what, body, tries

    def heard(self, c, mid, what, tries, status, raw):
        """Writes down what came of a message: only 200 moves anything on."""
        t = self.now()
        try:
            said = json.loads(raw)
        except ValueError:
            said = None
        said = said if isinstance(said, dict) else {}
        if status == 200:
            row = c.execute("SELECT about FROM bt_track_out WHERE id=?", (mid,)).fetchone()
            self._done(c, t, mid, what, json.loads(row[0]) if row else None, said)
            self.silent = False
        else:
            self.out["failed"] += 1
            self.silent = True
            # Nothing of what they say but our own codes and field names: /health shows this to everybody.
            words = [str(status), said.get("error")] + (said.get("fields") if isinstance(said.get("fields"), list) else [])
            why = " ".join(w for w in words if isinstance(w, str) and re.fullmatch(r"[a-z0-9_]{1,40}", w))
            if status in (0, 429) or status >= 500:
                c.execute("UPDATE bt_track_out SET next_at=? WHERE id=?", (t + _wait(what, tries), mid))
                print("bus-track: no answer to %s, try %d: %s" % (what, tries, why if status else raw.decode()), flush=True)
            else:
                if status in (401, 403):        # the key: nothing goes until somebody has changed it
                    c.execute("UPDATE bt_track_out SET next_at=? WHERE id=?", (t, mid))
                    c.execute("UPDATE bt_track_run SET stopped=? WHERE id=1", (why,))
                elif status == 409:             # the number was used: the same news goes under a new one
                    c.execute("DELETE FROM bt_track_out WHERE id=?", (mid,))
                else:
                    c.execute("UPDATE bt_track_out SET refused=? WHERE id=?", (why, mid))
                c.execute("UPDATE bt_track_run SET alarm=?, alarm_at=? WHERE id=1", ("%s was refused: %s" % (what, why), t))
                print("bus-track: ALARM: %s was refused: %s" % (what, why), flush=True)

    def _done(self, c, t, mid, what, about, said):
        self.out["sent"] += 1
        why = None if said.get("taken") is not False else str(said.get("why"))[:200]
        if why:
            self.out["notTaken"] += 1
            print("bus-track: %s not taken: %s%s" % (what, why, " (service %s, %s)" % tuple(about[:2]) if what == "stop_where" and about else ""), flush=True)
        if about and what == "bus_track":
            c.execute("INSERT INTO bt_track_cursor(reg, at) VALUES " + ",".join(["(?,?)"] * len(about)) +
                      " ON CONFLICT(reg) DO UPDATE SET at=excluded.at WHERE excluded.at > bt_track_cursor.at", [x for kv in about.items() for x in kv])
        elif about:
            c.execute("INSERT INTO bt_track_stops(service_id, town, lat4, lng4, at, why) VALUES(?,?,?,?,?,?) ON CONFLICT(service_id, town) "
                      "DO UPDATE SET lat4=excluded.lat4, lng4=excluded.lng4, at=excluded.at, why=excluded.why", about + [t, why])
        c.execute("DELETE FROM bt_track_out WHERE id=?", (mid,))
        c.execute("UPDATE bt_track_run SET answered_at=? WHERE id=1", (t,))

    def go(self):
        if not self.db(self.take):
            return {"ok": True, "on": True, "busy": True}
        try:
            while True:
                do = self.db(self.step)
                if do is None:
                    return self.out
                if do[0] == "wait":
                    self.sleep(max(0, do[1] - self.now()) / 1000)
                    continue
                _, mid, what, body, tries = do
                status, raw = post(self.cfg, body.encode())
                self.db(lambda c: self.heard(c, mid, what, tries, status, raw))
                if status == 200 and what == "bus_track":
                    self.out["points"] += sum(len(x["points"]) for x in json.loads(body)["tracks"])
        finally:
            self.db(self.let_go)


def _wait(what, tries):
    """Milliseconds from a message's `tries`-th failure to its next turn."""
    steps = AGAIN[what]
    return steps[min(tries, len(steps)) - 1] * 1000


def run(with_db, cfg, now=B.now_ms, sleep=time.sleep):
    """One run of the timer: what waits for an answer, then the new positions, then the stops. 100 seconds at most, and one
    sending. Returns counts only."""
    return _Run(with_db, cfg, now, sleep).go()


def health(with_db, now):
    """For /health, which anybody may read: no plate, no place, no key. `raise` is true in an alarm's first hour."""
    def read(c):
        return (c.execute("SELECT answered_at, stopped, alarm, alarm_at FROM bt_track_run WHERE id=1").fetchone(),
                c.execute("SELECT MIN(CASE WHEN refused IS NULL THEN made END), COUNT(refused), COUNT(*) FROM bt_track_out").fetchone())
    row, (oldest, refused, kept) = with_db(read)
    answered, stopped, alarm, at = row or (None, None, None, None)
    if alarm and not (stopped or refused or now - at < RAISE):
        alarm = None                                    # one that mended itself: a used number
    if not alarm and oldest and now - oldest > SILENT:
        alarm, at = "no answer for over an hour", oldest + SILENT
    return {"on": True, "lastAnswer": answered, "waiting": kept - refused, "refused": refused, "alarm": alarm,
            "raise": bool(alarm and now - at < RAISE)}
