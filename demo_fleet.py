"""Garage Saathi -- an invented demo fleet for a throwaway preview (the Saathi design trial, 7 Dec 2026).

A Vercel preview has no database of its own: it runs on a SQLite file in the function's /tmp, which starts empty and
is thrown away when the function is recycled. So that the owner can try a design on a phone with something on every
screen, a preview may ask for this fleet with DEMO_FLEET=1. It is the layout sweep's fleet (v2_layout_fleet.py: 100
buses, 2,400 parts, 110 crew, 300 job cards and the rest, every name and number invented), written through the
server's own push() as the owner, as the test kit writes it.

THREE LOCKS, so that it can never reach real records:
  - DEMO_FLEET=1 must be set (it is set nowhere but a preview's own environment);
  - ENABLE_DEMO_SEED=1 must be set too (the demo staff accounts, whose PINs are published in sync_server.py);
  - the server must be on a local SQLite file: with DATABASE_URL or Turso configured this does nothing at all.
And it writes only into an empty database (no record but users), so it runs once per fresh copy.
"""
import os
import secrets
import time


def wanted(S):
    return (os.environ.get("DEMO_FLEET", "") == "1" and S.ENABLE_DEMO_SEED
            and not S._USE_PG and not S._USE_TURSO)


def seed(S):
    if not wanted(S):
        return 0
    c = S.db()
    try:
        have = c.execute("SELECT COUNT(*) FROM records WHERE store<>'users'").fetchone()[0]
    finally:
        c.close()
    if have:
        return 0
    IDS = {}
    recs = []
    now = int(time.time() * 1000)

    def new_pin(role):
        while True:
            p = "%04d" % secrets.randbelow(10000)
            if len(set(p)) > 1 and not S.pin_refusal("u-new", role, p):
                return p

    def make_user(key, name, role):
        # Extra crew logins the fleet seats; their PINs are random and kept nowhere (the demo staff are enough).
        u = S.create_user(name, role, new_pin(role))
        IDS[key] = u["id"]
        return u["id"]

    def rec(store, rid, data, at=None):
        d = dict(data)
        d["id"] = rid
        d["updatedAt"] = at or now
        recs.append({"store": store, "id": rid, "data": d, "updatedAt": at or now})

    path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "v2_layout_fleet.py")
    g = {"S": S, "IDS": IDS, "now": now, "recs": recs, "rec": rec, "make_user": make_user, "time": time,
         "__name__": "demo_fleet_data"}
    with open(path, encoding="utf-8") as f:
        exec(compile(f.read(), path, "exec"), g)
    c = S.db()
    try:
        owner = c.execute("SELECT id,name,role FROM users WHERE id='u-owner'").fetchone()
    finally:
        c.close()
    actor = {"id": owner[0], "name": owner[1], "role": owner[2]}
    res = S.push(recs, actor)
    return res.get("applied", 0)
