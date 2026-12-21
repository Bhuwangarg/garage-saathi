# Bus timing: ported unchanged from harshutxo/gps_tracker bustrack/pickups.py (design: docs/superpowers/specs/2026-12-21-bus-timing-design.md).
"""Stop coordinates from ITS's Pickup Master export (office.mahalaxmibus.in → Company → Pickup Master → export).

The export has city, pickup name, latitude and longitude, but no point id, so a route's point is matched by
its city and name. A point is used only when:
  - the names match closely (after dropping phone numbers and punctuation);
  - the coordinates are inside India and not 0,0;
  - the point is within MAX_KM of the median of the other points of its city that have coordinates, when the
    city has at least three of them. On 11 Dec 2026 this caught Lucknow's "Awadh Choraha" placed in Jaipur.
"""
import csv
import difflib
import math
import re
import statistics

from bustime_its import valid_coords

MAX_KM = 40.0
MIN_RATIO = 0.85


def norm(s):
    s = re.sub(r"\d{8,}", " ", (s or "").lower())
    return re.sub(r"[^a-z0-9]+", " ", s).strip()


def km(a, b, c, d):
    p = math.pi / 180
    return 6371 * 2 * math.asin(math.sqrt(math.sin((c - a) * p / 2) ** 2
                                          + math.cos(a * p) * math.cos(c * p) * math.sin((d - b) * p / 2) ** 2))


def _f(x):
    try:
        return float(str(x).strip())
    except ValueError:
        return None


class PickupMaster:
    def __init__(self, rows):
        """rows: [{'city', 'name', 'lat', 'lng'}]."""
        self.by_city = {}
        for r in rows:
            self.by_city.setdefault(r["city"].strip().lower(), []).append(r)
        self.rejected = []
        for city, rs in self.by_city.items():
            good = [r for r in rs if valid_coords(r["lat"], r["lng"])]
            if len(good) >= 3:
                mla = statistics.median(r["lat"] for r in good)
                mlo = statistics.median(r["lng"] for r in good)
                for r in good:
                    d = km(mla, mlo, r["lat"], r["lng"])
                    if d > MAX_KM:
                        r["far_km"] = round(d)
                        self.rejected.append(r)

    @classmethod
    def read(cls, path):
        with open(path, newline="", encoding="utf-8-sig") as f:
            rows = list(csv.reader(f))
        try:
            h = next(i for i, r in enumerate(rows) if r and r[0].strip() == "City Name")
        except StopIteration:
            raise ValueError(f"{path}: no 'City Name' header row; is this the Pickup Master export?") from None
        head = [c.strip() for c in rows[h]]
        need = ("City Name", "Pickup Name", "Latitude", "Longitude")
        if any(n not in head for n in need):
            raise ValueError(f"{path}: missing columns {[n for n in need if n not in head]}")
        out = []
        for r in rows[h + 1:]:
            if len(r) < len(head) or not r[0].strip():
                continue
            d = dict(zip(head, r))
            if (d.get("Is Active") or "Active").strip().lower() not in ("active", ""):
                continue
            out.append({"city": d["City Name"].strip(), "name": d["Pickup Name"].split(" - ")[0].strip(),
                        "lat": _f(d["Latitude"]), "lng": _f(d["Longitude"])})
        return cls(out)

    def lookup(self, city, name):
        """(lat, lng) of the matching point, or None."""
        rs = self.by_city.get((city or "").strip().lower(), [])
        n = norm(name)
        best, score = None, 0.0
        for r in rs:
            s = difflib.SequenceMatcher(None, n, norm(r["name"])).ratio()
            if s > score:
                best, score = r, s
        if best is None or score < MIN_RATIO or "far_km" in best or not valid_coords(best["lat"], best["lng"]):
            return None
        return best["lat"], best["lng"]
