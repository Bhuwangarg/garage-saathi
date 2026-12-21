# Bus timing: ported unchanged from harshutxo/gps_tracker bustrack/b2c.py (design: docs/superpowers/specs/2026-12-21-bus-timing-design.md).
"""Every service's stops and times from Mahalaxmi's own booking site (mahalaxmibus.in), until the ITS API key comes.

mahalaxmibus.in is ITS's B2C site, and its anonymous JSON carries the same route rows as the API's
GetAvailableRoutes_STax: RouteTimeID, RouteTime, the city list (RTPD_CityList), and the boarding points of the
searched FROM city and the dropping points of the searched TO city, each `id|name|time|phone`. It has no
coordinates: those come from ITS's Pickup Master export (pickups.py) or the overrides file.

It is the live booking site, so this client is slow and narrow (a port of pricing-watch/its_b2c.py):
  - two read-only endpoints for searching and one for the city list: nothing is held, blocked or booked;
  - at least PACE_S seconds between calls, one retry after a timeout or a 5xx, and a cap on calls per run;
  - phone numbers are removed from point strings as they arrive.

Finding every service without searching all ~4,400 sellable city pairs (discover):
  1. search pairs from the site's city list, skipping a pair that a service already found runs in that order;
  2. for every service found, search (each city on it -> its last city) for that city's boarding points and
     (its first city -> each city) for the dropping points.
A service whose ends are covered by others in step 1 is still found in step 2 if it shares any searched pair.
"""
import gzip
import http.cookiejar
import json
import re
import socket
import time
import urllib.error
import urllib.request

BASE = "https://mahalaxmibus.in"
UA = "MahalaxmiBusTracker/1.0 (operator's own timing tracker; read-only)"
WM = "/Web_Methods"
EP_CITIES = WM + "/MainPage.aspx/GetMainPage_Details"
EP_BIND = WM + "/MainPage.aspx/Bind_AvailableRoutes"
EP_RJ = WM + "/AvailbleRoutes.aspx/BindAvailableRoutes_RJ"     # sic
ALLOWED = (EP_CITIES, EP_BIND, EP_RJ)
PACE_S = 1.0

PHONE = re.compile(r"(?:\+?91[\s-]?)?(?<!\d)[6-9]\d{9}(?!\d)")
LONGNUM = re.compile(r"(?<!\d)\d{8,}(?!\d)")


class SiteError(Exception):
    def __init__(self, reason, retry=False):
        super().__init__(reason)
        self.retry = retry


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def scrub(s):
    return LONGNUM.sub("", PHONE.sub("", s)) if isinstance(s, str) else s


def decode(raw):
    if raw[:2] == b"\x1f\x8b":
        raw = gzip.decompress(raw)
    try:
        j = json.loads(raw.decode("utf-8-sig"))
    except (ValueError, UnicodeDecodeError):
        raise SiteError("not json", retry=True) from None
    d = j.get("d") if isinstance(j, dict) else None
    if not isinstance(d, dict):
        raise SiteError("no d envelope", retry=True)
    if d.get("isUrlExpired"):
        raise SiteError("session expired", retry=True)
    data = d.get("data")
    if isinstance(data, str):
        try:
            return json.loads(data)
        except ValueError:
            return data
    return data


class Client:
    """Same reads as its.Client (routes, boarding_details) so its.collect can use either."""

    def __init__(self, base=BASE, pace_s=PACE_S, timeout=20, max_calls=6000, opener_factory=None,
                 sleep=time.sleep, clock=time.monotonic, log=None):
        self.base = base.rstrip("/")
        self.pace_s, self.timeout, self.max_calls = pace_s, timeout, max_calls
        self.opener_factory = opener_factory or (lambda: urllib.request.build_opener(
            urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()), _NoRedirect()))
        self.sleep, self.clock, self.log = sleep, clock, log or (lambda m: None)
        self.calls = 0
        self._last = None

    def _post(self, session, path, body):
        if path not in ALLOWED:
            raise ValueError("endpoint not allowed: " + path)
        if self.calls >= self.max_calls:
            raise SiteError(f"call cap reached ({self.max_calls})")
        if self._last is not None:
            wait = self.pace_s - (self.clock() - self._last)
            if wait > 0:
                self.sleep(wait)
        self._last = self.clock()
        self.calls += 1
        req = urllib.request.Request(self.base + path, data=json.dumps(body).encode(), method="POST", headers={
            "Content-Type": "application/json; charset=utf-8", "Accept": "application/json",
            "Accept-Encoding": "gzip", "User-Agent": UA, "Origin": self.base, "Referer": self.base + "/"})
        try:
            with session.open(req, timeout=self.timeout) as r:
                raw = r.read()
        except urllib.error.HTTPError as e:
            raise SiteError(f"http {e.code}", retry=e.code >= 500) from None
        except (socket.timeout, TimeoutError):
            raise SiteError("timeout", retry=True) from None
        except Exception as e:
            raise SiteError(f"network: {str(e)[:100]}", retry=True) from None
        return decode(raw)

    def _twice(self, what, fn):
        try:
            return fn()
        except SiteError as e:
            if not e.retry:
                raise
            self.log(f"{what}: {e}; retrying in 5 s")
            self.sleep(5)
            return fn()

    def cities(self):
        """[(from_id, from_name, to_id, to_name)] for every pair the site sells."""
        def go():
            data = self._post(self.opener_factory(), EP_CITIES, {})
            rows = data.get("cityList") if isinstance(data, dict) else None
            if not isinstance(rows, list):
                raise SiteError("no cityList", retry=True)
            return [(r["FromCityID"], r["FromCity"], r["ToCityID"], r["ToCity"]) for r in rows
                    if isinstance(r, dict) and r.get("FromCityID") and r.get("ToCityID")]
        return self._twice("cities", go)

    def routes(self, from_id, to_id, iso_date):
        y, m, d = iso_date[:10].split("-")
        sri = {"fromCityID": int(from_id), "toCityID": int(to_id), "fromCityName": "", "toCityName": "",
               "jdate": f"{d}-{m}-{y}", "jdateR": "", "isBindReturnRoute": 0, "redirectUrl": "", "msg": "",
               "fromCityID1": 0, "toCityID1": 0, "fromCityName1": "", "toCityName1": "", "journeyDate1": "",
               "tripType": 0, "fromCityID2": 0, "toCityID2": 0, "fromCityName2": "", "toCityName2": "",
               "journeyDate2": ""}

        def go():
            s = self.opener_factory()           # the site keeps the last search in the session
            self._post(s, EP_BIND, {"SRI": sri})
            data = self._post(s, EP_RJ, {})
            rows = (data.get("data") if isinstance(data, dict) else None) or []
            if not isinstance(rows, list):
                raise SiteError("trips are not a list", retry=True)
            out = []
            for r in rows:
                if isinstance(r, dict):
                    r = dict(r)
                    for k in ("BoardingPoints", "DroppingPoints"):
                        r[k] = scrub(r.get(k))
                    out.append(r)
            return out
        return self._twice(f"search {from_id}>{to_id}", go)

    def boarding_details(self, reference_number):
        return []                              # the site has no coordinates


def city_list(row):
    """['Jaipur', 'Dausa', ...] from RTPD_CityList, with or without '(2:30 AM)' times."""
    names = []
    for part in re.split(r"\)\s*-\s*|-(?![^(]*\))", str(row.get("RTPD_CityList") or "")):
        n = re.sub(r"\s*\([^)]*\)?\s*$", "", part).strip()
        if n and n not in names:
            names.append(n)
    return names


def discover(client, iso_date, log=print, max_searches=3000, pairs=None):
    """{route_time_id: service} like its.collect, found with as few searches as the rule above allows."""
    all_pairs = client.cities()
    ids = {}
    for f, fn, t, tn in all_pairs:
        ids.setdefault(fn.strip().lower(), f)
        ids.setdefault(tn.strip().lower(), t)
    services, searched, order, failed = {}, set(), {}, []

    def search(f, t, again=False):
        if not again and ((f, t) in searched or len(searched) >= max_searches):
            return
        searched.add((f, t))
        try:
            rows = client.routes(f, t, iso_date)
        except SiteError as e:
            log(f"search {f}->{t}: {e}")
            if not again:
                failed.append((f, t))
            return
        for r in rows:
            rtid = str(r.get("RouteTimeID") or "").strip()
            if not rtid:
                continue
            svc = services.setdefault(rtid, {"route_name": (r.get("RouteName") or "").strip(),
                                              "start_minute": None, "rows": [], "coords": {},
                                              "boarding_refs": {}, "cities": []})
            if svc["start_minute"] is None:
                from bustime_its import minutes_of_day
                svc["start_minute"] = minutes_of_day(r.get("RouteTime"))
            svc["rows"].append(r)
            if not svc["cities"]:
                svc["cities"] = [n for n in city_list(r)]
                cid = [ids.get(n.lower()) for n in svc["cities"]]
                order[rtid] = {c: i for i, c in enumerate(cid) if c}

    def explained(f, t):
        return any(o.get(f) is not None and o.get(t) is not None and o[f] < o[t] for o in order.values())

    if pairs:
        for f, t in pairs:
            search(f, t)
    else:
        for i, (f, _, t, _) in enumerate(all_pairs, 1):
            if not explained(f, t):
                search(f, t)
            if i % 200 == 0:
                log(f"discovery: {i}/{len(all_pairs)} pairs looked at, {len(searched)} searched, "
                    f"{len(services)} services")
    log(f"discovery done: {len(services)} services from {len(searched)} searches")

    for n, (rtid, svc) in enumerate(list(services.items()), 1):
        cid = [ids.get(c.lower()) for c in svc["cities"]]
        cid = [c for c in cid if c]
        if len(cid) < 2:
            continue
        first, last = cid[0], cid[-1]
        for c in cid[:-1]:
            search(c, last)                    # boarding points of c
        for c in cid[1:]:
            search(first, c)                   # dropping points of c
        if n % 10 == 0:
            log(f"stops: {n}/{len(services)} services, {len(searched)} searches so far")
    if failed:                                 # network blips (this PC's DNS drops out now and then)
        log(f"searching {len(failed)} failed pairs again")
        client.sleep(30)
        for f, t in failed:
            search(f, t, again=True)
    log(f"{len(services)} services, {len(searched)} searches, {client.calls} calls")
    return services


def repair(client, services, iso_date, pairs, log=print):
    """Search pairs again (ones that failed in an earlier run) and add what they find to known services."""
    found = 0
    for f, t in pairs:
        try:
            rows = client.routes(f, t, iso_date)
        except SiteError as e:
            log(f"search {f}->{t} failed again: {e}")
            continue
        for r in rows:
            svc = services.get(str(r.get("RouteTimeID") or "").strip())
            if svc is not None:
                svc["rows"].append(r)
                found += 1
    return found
