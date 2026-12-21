# Bus timing: ported unchanged from harshutxo/gps_tracker bustrack/its.py (design: docs/superpowers/specs/2026-12-21-bus-timing-design.md).
"""Stops and scheduled times from ITS's own B2C API ("API Own B2C", the JSON system behind mahalaxmibus.in).

Where the data comes from (Bhuwan, 9 Dec 2026):
  - GetAvailableRoutes_STax (one city pair, one date) lists every service with its boarding points in the
    searched FROM city and its dropping points in the searched TO city, each with a time: `id|name|time|phone#...`.
  - GetBoardingPointDetails (one journey, by ReferenceNumber) adds latitude and longitude, for boarding points only.
  - Dropping points come without coordinates: they can be filled in by hand (stop-coords CSV, see below).
  - The service id is ITS's RouteTimeID, which the Departures board uses too.

A service's full list of stops therefore needs several searches: every city it serves as a FROM city gives
that city's boarding points, every city as a TO city gives its dropping points. `collect` searches every
(source, destination) pair ITS offers, or the ones asked for, and merges the answers by RouteTimeID.

Access: ITS answers only allow-listed IPs, so calls go through Mahalaxmi's relay (mahalaxmi-web/relay), which
forwards exactly the read-only methods used here. This client can call nothing else: no block, book or cancel.
Errors never contain the key, the relay key or a token.
"""
import base64
import csv
import gzip
import json
import re
import socket
import time
import urllib.error
import urllib.parse
import urllib.request

EP_TOKEN = "/GenerateAccessToken"
EP_REFRESH = "/RefreshAccessToken"
EP_SOURCES = "/api/Route/GetSources"
EP_DESTS = "/api/Route/GetDestinationsBasedOnSource"
EP_ROUTES = "/api/Route/GetAvailableRoutes_STax"
EP_BOARDING = "/api/Route/GetBoardingPointDetails"
READ_PATHS = (EP_SOURCES, EP_DESTS, EP_ROUTES, EP_BOARDING)

DEFAULT_BASE = "https://apiownb2cres.itspl.net"
UA = "MahalaxmiBusTracker/1.0 (Mahalaxmi Travels timing tracker, read-only)"
DEFAULT_TTL_S = 10 * 60
EARLY_S = 60


class ItsError(Exception):
    pass


class _Unauthorized(Exception):
    pass


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def _jwt_exp(token):
    parts = token.split(".")
    if len(parts) != 3:
        return None
    try:
        exp = json.loads(base64.urlsafe_b64decode(parts[1] + "=" * (-len(parts[1]) % 4))).get("exp")
        return float(exp) if isinstance(exp, (int, float)) and not isinstance(exp, bool) else None
    except Exception:
        return None


def find_token(data):
    """The access token wherever ITS puts it: a bare string or a `token`-like key up to three levels down."""
    if isinstance(data, str) and data.strip():
        return data.strip()
    if isinstance(data, dict):
        for k, v in data.items():
            if str(k).lower() in ("token", "accesstoken", "access_token", "jwt") and isinstance(v, str) and v:
                return v
        for v in data.values():
            t = find_token(v) if isinstance(v, dict) else None
            if t:
                return t
    return None


class Client:
    """Read-only ITS API client: VerifyCall key -> token -> Bearer calls, one fresh token on a refusal."""

    def __init__(self, key, base=None, relay_key=None, timeout=20, pace_s=0.5, max_calls=3000,
                 opener=None, sleep=time.sleep, wall=time.time):
        if not key:
            raise ItsError("ITS_API_KEY is not set")
        self.base = (base or DEFAULT_BASE).rstrip("/")
        self._key, self._relay_key = key, relay_key
        host = (urllib.parse.urlparse(self.base).hostname or "").lower()
        # The relay key goes to our relay only, never to an ITS host.
        self._relay = {"x-relay-key": relay_key} if relay_key and not host.endswith("itspl.net") else {}
        self.timeout, self.pace_s, self.max_calls = timeout, pace_s, max_calls
        self.opener = opener or urllib.request.build_opener(_NoRedirect())
        self.sleep, self.wall = sleep, wall
        self.calls = 0
        self._access, self._expires, self._last = None, 0.0, None

    def _scrub(self, text):
        for s in (self._key, self._relay_key, self._access):
            if s and len(s) >= 4:
                text = text.replace(s, "***")
        return text

    def _raw(self, path, headers, query=None, body=None):
        url = self.base + path + ("?" + urllib.parse.urlencode(query) if query else "")
        hdrs = {"Accept": "application/json", "Accept-Encoding": "gzip", "User-Agent": UA, **self._relay, **headers}
        data = None
        if body is not None:
            data = json.dumps(body).encode()
            hdrs["Content-Type"] = "application/json; charset=utf-8"
        if self._last is not None:
            wait = self.pace_s - (self.wall() - self._last)
            if wait > 0:
                self.sleep(wait)
        self._last = self.wall()
        try:
            with self.opener.open(urllib.request.Request(url, data=data, method="POST", headers=hdrs),
                                  timeout=self.timeout) as r:
                raw = r.read()
        except urllib.error.HTTPError as e:
            if e.code == 401:
                raise _Unauthorized()
            raise ItsError(f"http {e.code} on {path}") from None
        except (socket.timeout, TimeoutError):
            raise ItsError(f"timeout on {path}") from None
        except Exception as e:
            raise ItsError(f"network on {path}: {self._scrub(str(e))[:120]}") from None
        try:
            if raw[:2] == b"\x1f\x8b":
                raw = gzip.decompress(raw)
            env = json.loads(raw.decode("utf-8"))
        except Exception:
            raise ItsError(f"{path} did not answer JSON") from None
        if not isinstance(env, dict) or "status" not in env:
            raise ItsError(f"{path} did not answer an envelope")
        try:
            status = int(env.get("status"))
        except (TypeError, ValueError):
            status = None
        if status in (1, 200):
            return env.get("data")
        msg = str(env.get("message") or "").strip()
        if msg.lower().startswith("no data found"):
            return None
        if "unauthori" in msg.lower():
            raise _Unauthorized()
        raise ItsError(f"ITS refused {path}: status {env.get('status')} {self._scrub(msg)[:80]}")

    def _token(self, fresh):
        if not fresh and self._access and self._expires - EARLY_S > self.wall():
            return self._access
        old, self._access = (None if fresh else self._access), None
        data = None
        if old:
            try:
                data = self._raw(EP_REFRESH, {"RefreshToken": old})
            except (ItsError, _Unauthorized):
                data = None
        if not find_token(data):
            try:
                data = self._raw(EP_TOKEN, {"VerifyCall": self._key})
            except _Unauthorized:
                raise ItsError("ITS refused the API key") from None
        tok = find_token(data)
        if not tok:
            raise ItsError("ITS gave no token")
        self._access = tok
        self._expires = _jwt_exp(tok) or self.wall() + DEFAULT_TTL_S
        return tok

    def post(self, path, query=None, body=None):
        """Envelope data of one read-only call; None when ITS says "No data found!"."""
        if path not in READ_PATHS:
            raise ItsError(f"{path} is not a read-only call")
        for fresh in (False, True):
            if self.calls >= self.max_calls:
                raise ItsError(f"call cap reached ({self.max_calls})")
            self.calls += 1
            try:
                return self._raw(path, {"Authorization": "Bearer " + self._token(fresh)}, query, body)
            except _Unauthorized:
                if fresh:
                    raise ItsError(f"ITS refused {path} even with a new token") from None
        return None

    # -- the four reads ----------------------------------------------------------------
    def sources(self):
        return _rows(self.post(EP_SOURCES), "itsSources")

    def destinations(self, source_id):
        return _rows(self.post(EP_DESTS, query={"SourceID": source_id}), "itsDestinations")

    def routes(self, from_id, to_id, iso_date):
        body = {"fromCityID": int(from_id), "toCityID": int(to_id), "journeyDate": iso_date}
        return _rows(self.post(EP_ROUTES, body=body), "allRouteBusLists")

    def boarding_details(self, reference_number):
        return _rows(self.post(EP_BOARDING, query={"ReferenceNumber": reference_number}), None)


def _rows(data, key):
    """The list of records in an answer: data[key], or the first list found in data."""
    if data is None:
        return []
    if isinstance(data, list):
        return [r for r in data if isinstance(r, dict)]
    if isinstance(data, dict):
        if key and isinstance(data.get(key), list):
            return [r for r in data[key] if isinstance(r, dict)]
        for v in data.values():
            if isinstance(v, list) and all(isinstance(r, dict) for r in v):
                return v
    raise ItsError(f"unexpected answer shape ({type(data).__name__})")


# ---------------------------------------------------------------- parsing

_TIME = re.compile(r"^\s*(\d{1,2}):(\d{2})\s*([AaPp][Mm])?\s*$")


def minutes_of_day(text):
    """'03:42 AM' -> 222, '15:05' -> 905; None if unreadable."""
    m = _TIME.match(str(text or ""))
    if not m:
        return None
    h, mi, ap = int(m.group(1)), int(m.group(2)), (m.group(3) or "").upper()
    if ap:
        if not 1 <= h <= 12:
            return None
        h = h % 12 + (12 if ap == "PM" else 0)
    if h > 23 or mi > 59:
        return None
    return h * 60 + mi


def parse_points(text, kind):
    """ITS's `id|name|time|phone#id|name|time|phone...` (dropping points have no phone).

    Returns [{id, name, minute, kind}]; entries without an id or a readable time are skipped.
    """
    out = []
    for part in str(text or "").split("#"):
        f = part.split("|")
        if len(f) < 3 or not f[0].strip():
            continue
        minute = minutes_of_day(f[2])
        if minute is None:
            continue
        out.append({"id": f[0].strip(), "name": f[1].strip(), "minute": minute, "kind": kind})
    return out


_LAT = re.compile(r"(^|_)(lat|latitude)$", re.I)
_LNG = re.compile(r"(^|_)(lng|lon|long|longitude)$", re.I)
_ID = re.compile(r"(^|_)(id|pickupid|pickup_id|boardingpointid|bpid|pm_pickupid|pickupmanid)$", re.I)


def _num(v):
    try:
        x = float(str(v).strip())
    except (TypeError, ValueError):
        return None
    return x


def parse_coords(rows):
    """{point_id: (lat, lng)} from GetBoardingPointDetails rows.

    ITS's field names for this call are not in our samples yet, so any key that ends in lat/latitude and
    lng/lon/longitude is read, and the id is the first key that looks like a pickup id. Zero, blank or
    out-of-India values count as missing.
    """
    out = {}
    for r in rows:
        lat = next((_num(v) for k, v in r.items() if _LAT.search(str(k))), None)
        lng = next((_num(v) for k, v in r.items() if _LNG.search(str(k))), None)
        pid = next((str(v).strip() for k, v in r.items() if _ID.search(str(k)) and str(v).strip()), None)
        if pid and valid_coords(lat, lng):
            out[pid] = (lat, lng)
    return out


def valid_coords(lat, lng):
    """Inside India's bounding box (and not 0,0, which is how a blank field often arrives)."""
    return lat is not None and lng is not None and 6.0 <= lat <= 37.5 and 68.0 <= lng <= 97.5


# ---------------------------------------------------------------- building services

def collect(client, iso_date, pairs=None, log=print):
    """Search every (from, to) pair for iso_date and merge the answers per RouteTimeID.

    pairs: [(from_id, to_id)] to search; None asks ITS for every source and its destinations.
    Returns {route_time_id: {"route_name", "start_minute", "rows": [route rows], "coords": {id: (lat, lng)},
    "coords_asked": set(ids)}}.
    """
    if pairs is None:
        pairs = []
        for s in client.sources():
            for d in client.destinations(s.get("CM_CityID")):
                pairs.append((s.get("CM_CityID"), d.get("CM_CityID")))
        log(f"{len(pairs)} city pairs to search")
    services = {}
    for i, (f, t) in enumerate(pairs, 1):
        try:
            rows = client.routes(f, t, iso_date)
        except ItsError as e:
            log(f"pair {f}->{t}: {e}")
            continue
        for r in rows:
            rtid = str(r.get("RouteTimeID") or "").strip()
            if not rtid:
                continue
            svc = services.setdefault(rtid, {"route_name": (r.get("RouteName") or "").strip(),
                                              "start_minute": minutes_of_day(r.get("RouteTime")),
                                              "rows": [], "coords": {}, "boarding_refs": {}})
            svc["rows"].append(r)
            city = r.get("FromCityId") or r.get("FromCityID")
            if r.get("ReferenceNumber") and city not in svc["boarding_refs"]:
                svc["boarding_refs"][city] = r["ReferenceNumber"]
        if i % 50 == 0:
            log(f"{i}/{len(pairs)} pairs searched, {len(services)} services so far")
    for rtid, svc in services.items():
        for city, ref in svc["boarding_refs"].items():
            try:
                svc["coords"].update(parse_coords(client.boarding_details(ref)))
            except ItsError as e:
                log(f"boarding details {rtid} city {city}: {e}")
    return services


def service_points(svc):
    """Every point of one service in running order, with its minutes after the route's start.

    Boarding points come from the rows where a city is the FROM city, dropping points from the rows where
    it is the TO city; a point that is both keeps one entry (kind 'both') at its earlier time. Order is by
    time after the route's start, which is unambiguous for a trip shorter than 24 hours.
    """
    start = svc.get("start_minute")
    pts = {}
    for r in svc["rows"]:
        board = parse_points(r.get("BoardingPoints"), "boarding")
        drop = parse_points(r.get("DroppingPoints"), "dropping")
        for p in board:
            p["city"] = (r.get("FromCityName") or "").strip()
        for p in drop:
            p["city"] = (r.get("ToCityName") or "").strip()
        for p in board + drop:
            key = p["id"]
            have = pts.get(key)
            if have is None:
                pts[key] = dict(p)
            elif have["kind"] != p["kind"]:
                have["kind"] = "both"
                have["minute"] = p["minute"] if _rel(p["minute"], start) < _rel(have["minute"], start) else have["minute"]
    if start is None:
        firsts = [p["minute"] for p in pts.values() if p["kind"] != "dropping"]
        start = min(firsts) if firsts else 0
    out = sorted(pts.values(), key=lambda p: (_rel(p["minute"], start), p["kind"] == "boarding", p["id"]))
    for p in out:
        p["after_start"] = _rel(p["minute"], start)
        p["coords"] = svc["coords"].get(p["id"])
    return out, start


def _rel(minute, start):
    return (minute - (start or 0)) % 1440


def read_overrides(path):
    """Stop-coordinates CSV filled in by the office: point_id,lat,lng[,skip].

    lat/lng give a point ITS has no coordinates for (dropping points), or correct wrong ones. skip=1 leaves
    a point out (a pickup van, a point the bus never drives past).
    """
    out = {}
    if not path:
        return out
    with open(path, newline="", encoding="utf-8-sig") as f:
        for i, r in enumerate(csv.DictReader(f), start=2):
            pid = (r.get("point_id") or "").strip()
            if not pid:
                continue
            skip = (r.get("skip") or "").strip().lower() in ("1", "y", "yes", "true")
            lat, lng = _num(r.get("lat")), _num(r.get("lng"))
            if not skip and not valid_coords(lat, lng):
                raise ValueError(f"{path} line {i}: point {pid} has no valid lat/lng (or set skip=1)")
            out[pid] = {"skip": skip, "coords": None if skip else (lat, lng)}
    return out


def schedule_rows(services, overrides=None, lookup=None):
    """(schedule rows for store.import_schedule, check rows: one per point with what is missing).

    Coordinates, first found wins: the overrides file, ITS's GetBoardingPointDetails, then lookup(city, name)
    (the Pickup Master export, pickups.PickupMaster.lookup).
    """
    overrides = overrides or {}
    rows, check = [], []
    for rtid in sorted(services, key=str):
        svc = services[rtid]
        pts, start = service_points(svc)
        if not pts:
            continue
        label = f"{pts[0]['name']} → {pts[-1]['name']}"
        route = svc["route_name"] or label
        seq = 0
        for p in pts:
            o = overrides.get(p["id"], {})
            coords, source = o.get("coords"), "override"
            if not coords:
                coords, source = p["coords"], "its"
            if not coords and lookup and not o.get("skip"):
                coords, source = lookup(p.get("city"), p["name"]), "pickup master"
            if not coords:
                source = ""
            status = "skipped" if o.get("skip") else ("ok" if coords else "no coordinates")
            abs_min = start + p["after_start"]
            check.append({"service_id": rtid, "route": route, "point_id": p["id"], "city": p.get("city", ""),
                          "name": p["name"],
                          "kind": p["kind"], "time": f"{(abs_min // 60) % 24:02d}:{abs_min % 60:02d}",
                          "day": abs_min // 1440, "lat": coords[0] if coords else "",
                          "lng": coords[1] if coords else "", "status": status, "source": source})
            if status != "ok":
                continue
            stop = f"{p['city']}: {p['name']}" if p.get("city") else p["name"]
            rows.append({"service_id": rtid, "route": route, "seq": seq, "stop": stop,
                         "lat": coords[0], "lng": coords[1],
                         "time": f"{(abs_min // 60) % 24:02d}:{abs_min % 60:02d}", "day": abs_min // 1440,
                         "kind": p["kind"], "point_id": p["id"]})
            seq += 1
    return rows, check


def coverage(check):
    """How many boarding and dropping points have coordinates, from ITS and from the overrides file."""
    out = {}
    for c in check:
        k = "dropping" if c["kind"] == "dropping" else "boarding"
        b = out.setdefault(k, {"points": 0, "from_its": 0, "from_override": 0, "from_pickup_master": 0,
                               "missing": 0, "skipped": 0})
        b["points"] += 1
        if c["status"] == "skipped":
            b["skipped"] += 1
        elif c["source"] == "its":
            b["from_its"] += 1
        elif c["source"] == "override":
            b["from_override"] += 1
        elif c["source"] == "pickup master":
            b["from_pickup_master"] += 1
        else:
            b["missing"] += 1
    out["services"] = len({c["service_id"] for c in check})
    return out


CHECK_COLUMNS = ["service_id", "route", "point_id", "city", "name", "kind", "time", "day", "lat", "lng", "status", "source"]


def write_check_csv(path, check):
    with open(path, "w", newline="", encoding="utf-8-sig") as f:
        w = csv.DictWriter(f, fieldnames=CHECK_COLUMNS)
        w.writeheader()
        w.writerows(check)


def client_from_env(env):
    return Client(env.get("ITS_API_KEY", ""), base=env.get("ITS_API_BASE") or None,
                  relay_key=env.get("ITS_RELAY_KEY") or None)
